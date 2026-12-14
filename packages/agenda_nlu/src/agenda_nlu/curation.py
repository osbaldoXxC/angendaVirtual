"""Rebuild development data from source. Uncertain examples remain available for review."""
from collections import Counter
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from .active_learning import read_state
from .corpus5000 import BASE, ROWS
from .coverage_expansion import expand
from .pilot import annotate, digest, read_lines
from .scope_policy import rejects_request
from .weak_labels import CATALOG
from .tokenizers import _tokens

VERSION = "curated-es-v7"
VALIDATION_VERSION = "curated-es-v2"
SPECIAL = {"negative", "multiple", "ambiguous", "correction", "out_of_scope"}


def curate(text, weak):
    """Pure rule/template intersection. A scope rejection cannot supply operation entities."""
    if rejects_request(text):
        return "OUT_OF_SCOPE", [], "scope_rejection"
    labels, votes = weak["intents"], weak["votes"]
    if not weak["eligible_single"] or len(labels) != 1 or set(weak["flags"]) & SPECIAL:
        return None, [], "ambiguous_or_complex"
    if set(weak["issues"]) - {"critical"} or votes["rules"] != labels or votes["template"] != labels[0]:
        return None, [], "unsupported_vote"
    if labels[0] == "OUT_OF_SCOPE" or labels[0] not in CATALOG["intents"]:
        return None, [], "unverified_scope"
    entities = []
    for entity in weak["entities"]:
        if entity.get("action") != 0:
            return None, [], "unlinked"
        entities.append({k:v for k,v in entity.items() if k!="action"})
    reason = "agreement"
    times = [e for e in entities if e["label"]=="TIME"]
    if len(times)>1:
        if (len(times)!=2 or any(e["label"]=="END_TIME" for e in entities)
                or not re.fullmatch(r"\s+(?:a|hasta|y las)\s+",text[times[0]["end"]:times[1]["start"]],re.I)
                or not re.search(r"\b(?:de|desde|entre)\s+(?:las\s+)?$",text[:times[0]["start"]],re.I)):
            return None, [], "unclear_times"
        times[1]["label"]="END_TIME"
        reason="time_range"
    if len({e["label"] for e in entities})!=len(entities):
        return None, [], "repeated_slot"
    return labels[0], entities, reason


def checked(row):
    if row["split"] not in ("train","validation") or row["intent"] not in CATALOG["intents"]:
        raise ValueError("Unexpected development record")
    text, entities = row["text"], row["entities"]
    if (row["intent"]=="OUT_OF_SCOPE" and entities) or (
            rejects_request(text) and row["intent"]!="OUT_OF_SCOPE"):
        raise ValueError("Refusal cannot be used to learn an operation")
    annotate(text,entities,CATALOG)
    words = list(_tokens(text,"word"))
    starts, ends = {tok[1] for tok in words}, {tok[2] for tok in words}
    if any(e["start"] not in starts or e["end"] not in ends for e in entities):
        raise ValueError("Invalid token boundary")
    return row


def owner_example(identity, text, assignment, decision):
    """Materialize a signed standalone training row, or give its exclusion reason."""
    if (decision["reviewed_by_human"] is not True or decision["split"]!="train"
            or assignment["split"]!="train"):
        raise ValueError("Decision outside signed review scope")
    if (len(decision["intents"])!=1 or decision["context"]["mode"]!="standalone"
            or set(decision["flags"]) & (SPECIAL-{"out_of_scope"})):
        return None, "dialogue"
    intent = decision["intents"][0]
    if not intent:
        return None, "owner"
    entities = [{k:v for k,v in e.items() if k!="action"} for e in decision["entities"]]
    try:
        return checked(dict(id=identity,text=text,intent=intent,entities=entities,group=assignment["group"],
                            split="train",reviewed_by_human=True,source="owner/"+decision["approval_sha256"])), "owner"
    except ValueError:
        return None, "incompatible_annotation"


def encode(rows):
    return "".join(json.dumps(row,sort_keys=True,ensure_ascii=False)+"\n" for row in rows).encode()


def save_version(directory, name, body):
    target = directory/f"{name}-{digest(body)[:16]}.jsonl"
    if target.exists():
        if target.read_bytes()!=body:
            raise ValueError("Version collision")
    else:
        with target.open("xb") as stream:
            stream.write(body)
    return dict(file=target.name,sha256=digest(body),rows=body.count(b"\n"))


def prepare(directory, accepted, conflicts, *, version=VERSION):
    """Called only after verification of selective decisions, never from unsigned drafts."""
    from .semantic_refinement import refine
    from .source_corrections import add_source_corrections
    from .range_correction import eligible_range
    from .quoted_roles import repair

    if version not in ("curated-es-v3", "curated-es-v4", "curated-es-v5", "curated-es-v6", VERSION):
        raise ValueError("Unsupported curation version")
    directory = Path(directory)
    rows, index, weak = read_state(directory)
    kept, excluded, dialogue, blind = [], [], [], []
    counters = {"train":Counter(),"validation":Counter()}
    for key, row in rows.items():
        split = index[key]["split"]
        decision = accepted.get(key)
        if decision is not None and (decision["reviewed_by_human"] is not True
                or decision["split"]!=split or split not in ("train","holdout")):
            raise ValueError("Decision outside signed review scope")
        if split=="holdout" and decision:
            blind.append(decision)
        if split not in counters:
            continue
        text = row["text"]
        if key in conflicts:
            excluded.append(dict(id=key,reason="conflict"))
            continue
        if decision:
            example, reason = owner_example(key,text,index[key],decision)
            if reason=="dialogue":
                dialogue.append(decision)
            elif example is None:
                excluded.append(dict(id=key,reason=reason))
            else:
                kept.append(example)
                counters[split][reason] += 1
            continue
        intent,entities,reason = curate(text,weak[key])
        source = (version if split=="train" else VALIDATION_VERSION)+"/"+reason
        if not intent:
            excluded.append(dict(id=key,reason=reason))
            continue
        try:
            example = checked(dict(id=key,text=text,intent=intent,entities=entities,group=index[key]["group"],
                                   split=split,reviewed_by_human=False,source=source))
        except ValueError:
            excluded.append(dict(id=key,reason="incompatible_annotation"))
            continue
        if split=="train":
            example, outcome = refine(example)
            if example is None:
                excluded.append(dict(id=key,reason=outcome))
                continue
            if outcome=="refined":
                reason=outcome
            if version==VERSION:
                example, correction = repair(example,weak[key])
                if example is None:
                    excluded.append(dict(id=key,reason=correction))
                    continue
                if correction=="repaired":
                    reason="quoted_roles"
        kept.append(example)
        counters[split][reason] += 1
    eligible = {item["id"] for item in excluded
                if item["reason"] in ("ambiguous_or_complex","unsupported_vote")
                and index[item["id"]]["split"]=="train"}
    if version in ("curated-es-v6",VERSION):
        eligible.update(item["id"] for item in excluded if item["reason"]=="repeated_slot"
                        and index[item["id"]]["split"]=="train"
                        and eligible_range(rows[item["id"]]["text"],weak[item["id"]]))
    eligible.difference_update(accepted)
    eligible.difference_update(conflicts)
    recovered = add_source_corrections(kept, rows, index, weak, set(index)-eligible,
                                       civil=version!="curated-es-v3",literal=version not in ("curated-es-v3","curated-es-v4"))
    restored = set()
    for original in recovered:
        identity = original["id"]
        if identity not in eligible or identity in restored:
            raise ValueError("Ineligible recovery")
        refined, _ = refine(original)
        if refined is not None:
            kept.append(refined)
            restored.add(identity)
            method = {"civil-es-v1":"civil_grammar","literal-es-v1":"literal_grammar"}.get(
                original["annotation_method"],"source_grammar")
            counters["train"][method]+=1
    excluded = [item for item in excluded if item["id"] not in restored]
    train = [r for r in kept if r["split"]=="train"]
    body = encode(kept)
    coverage = dict(training_sha256=digest(body),train_intents=dict(Counter(r["intent"] for r in train)),
                    train_entities=dict(Counter(e["label"] for r in train for e in r["entities"])))
    with TemporaryDirectory(dir=directory) as tmp:
        stage = Path(tmp)
        (stage/"base.jsonl").write_bytes(body)
        (stage/"coverage.json").write_text(json.dumps(coverage),"utf8")
        expand(stage/"coverage.json",stage/"base.jsonl",directory/"partitions.json",BASE/ROWS,
               stage/"synthetic.jsonl",stage/"expansion.json")
        extra = []
        for entry in read_lines(stage/"synthetic.jsonl"):
            item, reason = refine(entry)
            if item is None:
                raise ValueError("Uncertain synthetic template: "+reason)
            extra.append(item)
        catalog_intents = {r["intent"] for r in train+extra}
        catalog_entities = {e["label"] for r in train+extra for e in r["entities"]}
        if catalog_intents!=set(CATALOG["intents"]) or catalog_entities!=set(CATALOG["entities"]):
            raise ValueError("Incomplete training coverage after refinement")
    result = dict(version=version,selected=counters,synthetic_train=len(extra),
                  excluded_reasons=dict(Counter(r["reason"] for r in excluded)))
    for name, values in (("development",kept+extra),("quarantine",excluded),("owner-dialogue",dialogue),
                         ("independent-reference",blind)):
        result[name] = save_version(directory,name,encode(values))
    return result
