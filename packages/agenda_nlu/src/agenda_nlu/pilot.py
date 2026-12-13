"""Local candidate import and single-review annotation exchange. Never admits training data."""
from collections import Counter
from dataclasses import asdict
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
from unicodedata import normalize

from .bio_alignment import EntitySpan, spans_to_bio_ids
from .review_agreement import Review, Span, compare_independent_reviews
from .review_consensus import ReviewRecord, disagreement
from .tokenizers import TokenSpan

ROOT = Path(__file__).resolve().parents[2]
PILOT = ROOT / "data" / "pilot"
FLAGS = ("negative", "ambiguous", "incomplete", "multiple", "correction", "out_of_scope")


def digest(data):
    return sha256(data).hexdigest()


def _object(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate JSON field")
    return obj


def read_lines(path):
    lines = Path(path).read_text("utf-8-sig").split("\n")
    if lines and not lines[-1]:
        lines.pop()
    for number, line in enumerate(lines, 1):
        row = json.loads(line, object_pairs_hook=_object)
        if not isinstance(row, dict):
            raise ValueError(f"Expected JSON object at line {number}")
        yield row


def _name(value):
    return isinstance(value, str) and bool(value.strip()) and value == value.strip()


def candidates(*batches):
    """Append batches in memory. Keep exact original text, reject duplicate IDs and NFC copies."""
    manifest = json.loads((PILOT / "manifest.json").read_text("utf-8"))
    source = PILOT / manifest["file"]
    if digest(source.read_bytes()) != manifest["sha256"]:
        raise ValueError("Pilot checksum mismatch")
    rows, seen = {}, set()
    for path in (source, *batches):
        before = len(rows)
        for row in read_lines(path):
            if (set(row) != {"id", "text", "scenario_group", "review_status"}
                    or not all(_name(v) for v in row.values())
                    or row["review_status"] != "pending_human_review"):
                raise ValueError("Invalid candidate fields or status")
            key = normalize("NFC", " ".join(row["text"].split())).casefold()
            if key in seen or row["id"] in rows:
                raise ValueError(f"Duplicate candidate at {row['id']}")
            rows[row["id"]] = row
            seen.add(key)
        if before == len(rows) or len(rows) > manifest["target"]:
            raise ValueError("Empty batch or corpus target exceeded")
        if path == source and len(rows) != manifest["examples"]:
            raise ValueError("Wrong pilot size")
    return rows


def to_codepoint(text, offset):
    """Translate browser UTF-16 indices; never round half a surrogate pair."""
    if type(offset) is not int or not 0 <= offset <= len(text) * 2:
        raise ValueError("Invalid UTF-16 offset")
    raw = text.encode("utf-16-le")
    if offset * 2 > len(raw):
        raise ValueError("Offset outside text")
    return len(raw[:offset * 2].decode("utf-16-le"))


def annotate(text, raw, catalog, *, unit="codepoint"):
    """Return original Unicode spans and character BIO without learning a vocabulary."""
    if unit not in ("codepoint", "utf16") or not isinstance(raw, list):
        raise ValueError("Invalid span format")
    spans = []
    for item in raw:
        if not isinstance(item, dict) or set(item) != {"start", "end", "label", "value"}:
            raise ValueError("Incomplete span")
        start, end, label = item["start"], item["end"], item["label"]
        if unit == "utf16":
            start, end = to_codepoint(text, start), to_codepoint(text, end)
        if (type(start) is not int or type(end) is not int or not 0 <= start < end <= len(text)
                or not _name(label) or label not in catalog["entities"]
                or text[start:end] != item["value"] or not _name(item["value"])):
            raise ValueError("Invalid entity label, boundary or value")
        spans.append(Span(start, end, label))
    spans.sort()
    if any(a.end > b.start for a, b in zip(spans, spans[1:])):
        raise ValueError("Overlapping entities")
    tokens = tuple(TokenSpan(c, i, i + 1, 0) for i, c in enumerate(text) if not c.isspace())
    labels = ["O"] + [p + name for name in sorted(catalog["entities"]) for p in ("B-", "I-")]
    ids = spans_to_bio_ids(text, tokens, tuple(EntitySpan(s.start, s.end, s.label) for s in spans),
                           {name: i for i, name in enumerate(labels)})
    return tuple(spans), [(t.start, t.end, labels[i]) for t, i in zip(tokens, ids, strict=True)]


def read_review(path, rows, catalog, version):
    """Read only the owner's annotation draft. Approval requires a separate signed release."""
    result = read_historical_review(path, rows, catalog, version)
    if any(r.review.reviewer_id != "titular" for r in result[0].values()):
        raise ValueError("Only the project owner may review this dataset")
    return result


def read_historical_review(path, rows, catalog, version):
    """Parse archived annotations without granting approval or training access."""
    records, metadata = {}, {}
    for item in read_lines(path):
        key = item["id"]
        if key not in rows or key in records or item["guide_version"] != version:
            raise ValueError("Unknown, duplicate or stale review")
        text = rows[key]["text"]
        if item["text_sha256"] != digest(text.encode()):
            raise ValueError("Reviewed text changed")
        flags, intents = item["flags"], item["intents"]
        if (not isinstance(flags, list) or any(f not in FLAGS for f in flags)
                or len(set(flags)) != len(flags) or not isinstance(intents, list) or not intents
                or any(not _name(i) or i not in catalog["intents"] for i in intents)
                or (len(intents) > 1) != ("multiple" in flags)
                or not _name(item["reviewer_id"]) or not _name(item["evidence_reference"])):
            raise ValueError("Invalid labels or missing provenance")
        spans, bio = annotate(text, item["entities"], catalog)
        recorded = datetime.fromisoformat(item["recorded_at"])
        if recorded.utcoffset() is None:
            raise ValueError("Missing timezone")
        # Preserve repeated actions in order. Composite keys are for agreement only.
        review = Review(key, item["reviewer_id"], len(text), json.dumps(intents), spans)
        records[key] = ReviewRecord(review, item["text_sha256"], "sha256", version,
                                    recorded, item["evidence_reference"])
        metadata[key] = dict(flags=sorted(flags), intents=intents, bio=bio)
    if rows.keys() != records.keys() or len({r.review.reviewer_id for r in records.values()}) != 1:
        raise ValueError("Expected one reviewer and complete coverage")
    return records, metadata


def compare(left, right):
    first, a = left
    second, b = right
    if {r.review.reviewer_id.casefold() for r in first.values()} & {
        r.review.reviewer_id.casefold() for r in second.values()
    }:
        raise ValueError("Distinct reviewer identities are required")
    agreement = compare_independent_reviews([r.review for r in first.values()],
                                           [r.review for r in second.values()])
    conflicts = []
    for key in first:
        diff = disagreement(first[key], second[key])
        if a[key] != b[key]:
            conflicts.append(dict(**asdict(diff), first_flags=a[key]["flags"], second_flags=b[key]["flags"],
                                  first_intents=a[key]["intents"], second_intents=b[key]["intents"]))
    return dict(agreement=asdict(agreement), conflicts=conflicts, training_approved=False)


def progress(rows, catalog, metadata=None):
    counts = Counter(i for row in (metadata or {}).values() for i in row["intents"])
    return dict(candidates=len(rows), remaining=5000 - len(rows),
                required_human_reviewers=1, annotation_complete=bool(rows) and rows.keys() == (metadata or {}).keys(),
                scenarios=dict(Counter(row["scenario_group"] for row in rows.values())),
                annotated=len(metadata or {}), intent_occurrences={i: counts[i] for i in catalog["intents"]},
                unobserved_intents=[i for i in catalog["intents"] if not counts[i]],
                cases=dict(Counter(f for row in (metadata or {}).values() for f in row["flags"])),
                training_approved=False)
