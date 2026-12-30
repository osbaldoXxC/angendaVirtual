"""Verified candidate import and connected groups, before any model fitting."""
from collections import defaultdict, Counter
from hashlib import sha256
import json
from pathlib import Path
import re
from unicodedata import normalize

from .grouped_split import ApprovedExample, SplitConfig, split_connected_groups
from .pilot import ROOT, _object, candidates, read_lines

BASE = ROOT / "data" / "corpus5000"
ROWS = "Agenda_Virtual_ML02_5000_frases_candidatas.jsonl"
ORIGINS = "Agenda_Virtual_ML02_5000_procedencia.jsonl"
TEXT = "Agenda_Virtual_5000_frases.txt"
HOLDOUT = "holdout-v1.txt"


def load_frozen_holdout(rows, base=BASE):
    """Read the versioned holdout membership independently of local artifacts."""
    manifest = json.loads((base / "manifest.json").read_text("utf8"), object_pairs_hook=_object)
    metadata = manifest["frozen_holdout"]
    data = (base / HOLDOUT).read_bytes()
    if metadata["file"] != HOLDOUT or sha256(data).hexdigest() != metadata["sha256"]:
        raise ValueError("Frozen holdout manifest mismatch")
    lines = data.decode("ascii").splitlines()
    ids = frozenset(lines)
    if not ids or len(ids) != len(lines) or len(ids) != metadata["count"] or not ids.issubset(rows):
        raise ValueError("Frozen holdout must contain unique candidate IDs")
    return ids


def load_package(base=BASE):
    manifest = json.loads((base / "manifest.json").read_text("utf8"))
    for name in (ROWS, ORIGINS, TEXT):
        if sha256((base / name).read_bytes()).hexdigest() != manifest["source_files"][name]:
            raise ValueError(f"Package file changed: {name}")
    rows, origins, unique = {}, {}, set()
    texts = (base / TEXT).read_text("utf-8-sig").splitlines()
    for i, (row, origin, text) in enumerate(zip(read_lines(base / ROWS), read_lines(base / ORIGINS),
                                                 texts, strict=True), 1):
        key = row["id"]
        normalized = normalize("NFC", " ".join(text.split())).casefold()
        pilot = i <= 500
        if (key != f"ML02-CAND-{i:04d}" or key != origin["id"] or not normalized or normalized in unique
                or row["text"] != text or origin["text_sha256"] != sha256(text.encode()).hexdigest()
                or row["scenario_group"] != origin["scenario_group"]
                or row["review_status"] != "pending_human_review" or not origin["split_group"]
                or origin["source"] != ("original_pilot" if pilot else "synthetic_template_v2")
                or (not pilot and not origin["template_family"])):
            raise ValueError(f"Invalid provenance at row {i}")
        rows[key], origins[key] = row, origin
        unique.add(normalized)
    if len(rows) != 5000 or list(rows.values())[:500] != list(candidates().values()):
        raise ValueError("Original pilot or dataset size changed")
    return rows, origins


def _terms(text):
    text = "".join(c for c in normalize("NFD", text.casefold()) if not 0x300 <= ord(c) <= 0x36f)
    text = re.sub(r"https?://\S+|\b\d+(?:[:/.-]\d+)*\b", " valor ", text)
    text = re.sub(r"\b(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b", "semana", text)
    text = re.sub(r"\b(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b", "mes", text)
    return tuple(re.findall(r"\w+", text))


def group_candidates(rows, origins, *, links=(), contexts=None):
    """Union source groups, shared templates, contexts, explicit paraphrases and near copies.

    Shared trigrams are indexed, then checked with set Jaccard >= .8. This is a
    conservative candidate grouping heuristic, not proof of semantic independence.
    """
    if rows.keys() != origins.keys():
        raise ValueError("Provenance does not cover these rows")
    parent = {key: key for key in rows}

    def root(k):
        if k not in parent:
            raise ValueError("Link to unknown row")
        while k != parent[k]:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    def join(a, b):
        a, b = root(a), root(b)
        parent[max(a, b)] = min(a, b)

    first, tokens = {}, {}
    for key, row in rows.items():
        origin = origins[key]
        terms = _terms(row["text"])
        tokens[key] = terms
        for field, value in (("family", origin["template_family"]), ("split", origin["split_group"]),
                             ("normalized", terms), ("speaker", origin.get("speaker"))):
            if value:
                join(key, first.setdefault((field, value), key))
    for key, other in links:
        join(key, other)
    for key, context in (contexts or {}).items():
        if context.get("previous_id"):
            join(key, context["previous_id"])
    postings, grams = defaultdict(list), {}
    for key, terms in tokens.items():
        if len(terms) < 5:
            continue
        seq = frozenset(zip(terms, terms[1:], terms[2:]))
        counts = Counter(other for fragment in seq for other in postings[fragment])
        for other, intersection in counts.items():
            if 5 * intersection >= 4 * (len(seq) + len(grams[other]) - intersection):
                join(key, other)
        grams[key] = seq
        for fragment in seq:
            postings[fragment].append(key)
    # No speaker data are supplied. Namespace the missing-speaker isolation key
    # per component; it is not a claim about a real speaker's identity.
    return {k: dict(template_family=root(k), speaker=origins[k].get("speaker") or "no-audio/" + root(k))
            for k in rows}


def preview_split(rows, origins, groups, config: SplitConfig, *, frozen_holdout_ids=None):
    """Propose a split using only group identities; never grant approval or freeze it."""
    records = [ApprovedExample(k, row["text"], groups[k]["template_family"], groups[k]["speaker"],
                               "candidate-only/" + origins[k]["text_sha256"]) for k, row in rows.items()]
    split = split_connected_groups(records, config, frozen_holdout_ids=frozen_holdout_ids)
    for field in ("template_family", "split_group"):
        seen = {}
        for key, partition in split.assignments.items():
            group = origins[key][field]
            if group and seen.setdefault(group, partition) != partition:
                raise ValueError("Source family leakage")
    return split
