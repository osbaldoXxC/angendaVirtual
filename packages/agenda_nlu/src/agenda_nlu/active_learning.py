"""Selective, version-bound owner review. Hidden evaluation labels never enter training."""
from collections import Counter, defaultdict
from datetime import datetime
import hashlib
import hmac
import json
from pathlib import Path

from .corpus5000 import BASE, load_frozen_holdout, load_package
from .owner_approval import owner_key, local_directory
from .pilot import FLAGS, _object, annotate, digest, read_lines
from .pilot_cli import guide_version
from .semantic_catalog import load_catalog

PURPOSE = "agenda-nlu-selective-v1"
DIALOGUE = {"standalone", "clarification", "correction", "confirmation", "rejection", "unresolved"}
QUARANTINED = {"self_correction", "duplicate_assignment", "reminder_question", "multiple_recipients",
               "ambiguous_visibility", "unlabeled_creation", "conflicting_roles", "unclear_quoted_role"}
REASONS = QUARANTINED | {"split_required", "critical", "review_polarity", "conflicting_votes", "invalid_offsets",
           "unlinked", "unresolved_sequence", "unclassified", "template_only", "rule_only", "unaligned_word"}


def check_links(item, row, rows, assignments, catalog):
    key = row["id"]
    if (item["id"] != key or item["text_sha256"] != digest(row["text"].encode())
            or item["guide_version"] != guide_version(catalog) or item["reviewer_id"] != "titular"):
        raise ValueError("Stale review or mismatched reviewer")
    labels, flags, entities = item["intents"], item["flags"], item["entities"]
    excess = item.get("split_required", False)
    if (type(excess) is not bool or not isinstance(labels, list) or not isinstance(flags, list)
            or not isinstance(entities, list) or any(f not in FLAGS for f in flags) or len(set(flags)) != len(flags)
            or any(label not in catalog["intents"] for label in labels)
            or (excess and (labels or entities)) or not excess and not 1 <= len(labels) <= 5
            or ("multiple" in flags) != (excess or len(labels) > 1)):
        raise ValueError("Invalid action count or labels")
    plain = []
    for entity in entities:
        if type(entity.get("action")) is not int or not 0 <= entity["action"] < len(labels):
            raise ValueError("Missing action link")
        plain.append({k:v for k,v in entity.items() if k != "action"})
    _, bio = annotate(row["text"], plain, catalog)
    context = item["context"]
    if set(context) != {"mode","previous_id"} or context["mode"] not in DIALOGUE:
        raise ValueError("Unknown dialogue state")
    previous = context["previous_id"]
    if previous is not None and (previous == key or previous not in rows or context["mode"] == "standalone"
                                 or assignments[previous]["group"] != assignments[key]["group"]
                                 or assignments[previous]["split"] != assignments[key]["split"]):
        raise ValueError("Context must stay in the same connected group")
    return bio


def read_state(directory):
    rows, origins = load_package()
    holdout_ids = load_frozen_holdout(rows)
    index = json.loads((directory/"partitions.json").read_text("utf8"), object_pairs_hook=_object)
    if {key for key, assignment in index.items() if assignment["split"] == "holdout"} != holdout_ids:
        raise ValueError("Partitions changed the frozen holdout")
    coverage = json.loads((directory/"coverage.json").read_text("utf8"))
    if (digest((directory/"partitions.json").read_bytes()) != coverage["assignment_sha256"]
            or digest((directory/"training.jsonl").read_bytes()) != coverage["training_sha256"]):
        raise ValueError("Dataset changed since preparation")
    manifest = json.loads((BASE/"manifest.json").read_text("utf8"), object_pairs_hook=_object)
    if digest((directory/"weak.jsonl").read_bytes()) != manifest["weak_es_v1_sha256"]:
        raise ValueError("Weak annotation votes or entities differ from the versioned release")
    weak = {}
    groups = {}
    for item in read_lines(directory/"weak.jsonl"):
        key = item["id"]
        if (key in weak or item["provenance"] != origins[key] or item["reviewed_by_human"] is not False
                or any(item[k] != v for k,v in index[key].items())
                or groups.setdefault(item["group"],item["split"]) != item["split"]):
            raise ValueError("Invalid weak annotation provenance")
        weak[key] = item
    if rows.keys() != weak.keys() or rows.keys() != index.keys():
        raise ValueError("Incomplete weak data")
    return rows, index, weak


def select(rows, index, weak, scores, *, budget=80, evaluation=48, reviewed=frozenset()):
    """Rank only train by conflicts and uncertainty; blind sample holdout by group and hash."""
    choices, blind = defaultdict(list), defaultdict(list)
    for key in sorted(rows):
        group = index[key]["group"]
        tie = digest(("ML02-blind-v1/"+key).encode())
        if index[key]["split"] == "holdout":
            blind[group].append((tie, key))
            continue
        if key in reviewed or index[key]["split"] != "train":
            continue
        item = weak[key]
        issues = set(item["issues"]) & REASONS
        if "ambiguous" in item["flags"]:
            issues.add("ambiguous")
        prediction = scores.get(key)
        rank = 0.
        if prediction is not None:
            margin = prediction["margin"]
            confidence = prediction["confidence"]
            if not 0 <= margin <= 1 or not 0 <= confidence <= 1:
                raise ValueError("Invalid probability")
            rank = (1 - margin) + (1 - confidence)
            if prediction["intent"] not in item["intents"]:
                issues.add("model_disagreement")
            if prediction["invalid_bio"]:
                issues.add("invalid_bio")
            if margin < .2 or confidence < .55:
                issues.add("uncertain")
        # Ranking heuristics are for allocating review effort, never for authorizing operations.
        if not issues - {"rule_only"}:
            continue
        rank += sum(w for label,w in (("invalid_offsets",6),("critical",4),("invalid_bio",3),
                     ("conflicting_votes",3),("unclassified",2),("model_disagreement",2),
                     ("ambiguous",1),("template_only",1),("unlinked",1)) if label in issues)
        if issues & QUARANTINED:
            rank += 4
        choices[group].append((-rank,tie,key,sorted(issues)))

    def balanced(buckets, size):
        layers = defaultdict(list)
        for bucket in buckets.values():
            for i, value in enumerate(sorted(bucket)):
                layers[i].append(value)
        return [item for depth in sorted(layers) for item in sorted(layers[depth])][:size]

    return ({k:reasons for _,_,k,reasons in balanced(choices,budget)},
            [key for _,key in balanced(blind,evaluation) if key not in reviewed])


def load_scores(path, index):
    result = {}
    for prediction in read_lines(path):
        key = prediction["id"]
        if key in result or index[key]["split"] != "train":
            raise ValueError("Active learning only accepts unique train predictions")
        result[key] = prediction
    return result


def training_drafts(directory, curation, rows, index, weak):
    """Overlay the verified model inputs, never mutate the frozen vote release."""
    if not curation or curation.get("version") not in ("curated-es-v3","curated-es-v4","curated-es-v5","curated-es-v6","curated-es-v7"):
        return weak
    result = dict(weak)
    seen = set()
    for name in ("development", "quarantine"):
        info = curation[name]
        path = directory / info["file"]
        if path.resolve().parent!=directory.resolve() or digest(path.read_bytes())!=info["sha256"]:
            raise ValueError("Changed review inputs")
        for item in read_lines(path):
            key = item["id"]
            if name=="development" and item["source"].startswith("synthetic-") and key not in rows:
                continue
            if index[key]["split"]!="train":
                continue
            if key in seen:
                raise ValueError("Duplicate train decision")
            seen.add(key)
            vote = weak[key]
            if name=="quarantine":
                reason = item["reason"]
                if reason in QUARANTINED:
                    flags = ["correction"] if reason=="self_correction" else ["ambiguous"]
                    # Do not present a known suspect label as a suggested answer.
                    result[key] = dict(vote, intents=[], entities=[], flags=flags, issues=[reason])
                continue
            if (item["split"]!="train" or item["group"]!=index[key]["group"]
                    or item["text"]!=rows[key]["text"] or digest(item["text"].encode())!=index[key]["text_sha256"]):
                raise ValueError("Train suggestion no longer matches the original")
            if item.get("reviewed_by_human") is not False:
                continue
            intent = item["intent"]
            flags = [flag for flag in vote["flags"] if flag!="multiple"]
            if intent=="OUT_OF_SCOPE":
                flags=["out_of_scope"]
            result[key] = dict(vote, intents=[intent], entities=[dict(e,action=0) for e in item["entities"]],
                               flags=flags, issues=[i for i in vote["issues"] if i!="split_required"])
    return result


def review_payload(directory, scores_path, reviewed=frozenset(), *, curation=None):
    rows, index, weak = read_state(directory)
    weak = training_drafts(directory, curation, rows, index, weak)
    scores = load_scores(scores_path, index)
    active, blind = select(rows, index, weak, scores, reviewed=reviewed)
    catalog = load_catalog()
    items = []
    for key in (*active, *blind):
        row = rows[key]
        common = dict(id=key, text=row["text"], sha=index[key]["text_sha256"], group=index[key]["group"])
        if key in active:
            from .curation import curate
            item = weak[key]
            intent, entities, reason = curate(row["text"],item)
            if reason=="scope_rejection":
                item = dict(item,intents=["OUT_OF_SCOPE"],entities=[],flags=["out_of_scope"],issues=[])
            elif reason=="time_range":
                item = dict(item,entities=entities)
                item["entities"] = [dict(e,action=0) for e in entities]
            common.update(reasons=active[key], blind=False, scenario=row["scenario_group"],
                          draft={k:item[k] for k in ("intents","entities","flags")},
                          split_required="split_required" in item["issues"])
        else:
            common.update(reasons=["blind"], blind=True, scenario="", draft=None, split_required=False)
        items.append(common)
    return dict(rows=items, catalog=catalog, version=guide_version(catalog), purpose=PURPOSE,
                partition=digest((directory/"partitions.json").read_bytes()))


def private_form(payload, key):
    data = json.dumps(payload,ensure_ascii=False).replace("<","\\u003c").replace("&","\\u0026")
    template = Path(__file__).with_name("selective.html").read_text("utf8")
    return template.replace("__OWNER__", key.hex(), 1).replace("__DATA__", data, 1)


def verify_selective(path, directory, key):
    if path.stat().st_size > 64*1024*1024 or len(key) != 32:
        raise ValueError("Invalid envelope")
    raw = json.loads(path.read_text("utf8"),object_pairs_hook=_object)
    blob = raw["payload"]
    if not hmac.compare_digest(hmac.digest(key, blob.encode(), "sha256").hex(), raw["signature"]):
        raise ValueError("Signature mismatch")
    body = json.loads(blob,object_pairs_hook=_object)
    if (body["purpose"] != PURPOSE or body["partition"] != digest((directory/"partitions.json").read_bytes())
            or not body["items"]):
        raise ValueError("Invalid scope or partition")
    rows, index, _ = read_state(directory)
    catalog = load_catalog()
    result = {}
    blind_sample = None
    approved = datetime.fromisoformat(body["approved_at"])
    for item in body["items"]:
        identity = item["id"]
        when = datetime.fromisoformat(item["recorded_at"])
        split = index[identity]["split"]
        if (identity in result or approved.utcoffset() is None or when.utcoffset() is None or when > approved
                or split not in ("train","holdout")):
            raise ValueError("Invalid owner decision")
        if split == "holdout":
            if blind_sample is None:
                holdout_ids = [key for key, assignment in index.items() if assignment["split"] == "holdout"]
                _, sampled = select(holdout_ids, index, {}, {}, budget=0, evaluation=48)
                blind_sample = set(sampled)
            if identity not in blind_sample:
                raise ValueError("Outside the fixed blind sample")
        bio = check_links(item,rows[identity],rows,index,catalog)
        result[identity] = dict(item, bio=bio, split=split, reviewed_by_human=True,
                                approval_sha256=digest(blob.encode()))
    for identity in result:
        seen = set()
        while identity in result:
            if identity in seen:
                raise ValueError("Cyclic conversation")
            seen.add(identity)
            identity = result[identity]["context"]["previous_id"]
    return result
