"""Versioned literal-boundary proposal for weak training records only."""
from collections import Counter
from copy import deepcopy
import re

from .auto_pipeline import check, save
from .bio_alignment import EntitySpan
from .catalog_training_approval import verify_current
from .curation import checked, encode, save_version
from .explicit_date import MONTHS, explicit_date
from .frame_probes import _key
from .integral_evaluation import ARTIFACTS, DOCS, development
from .integral_turn import components
from .literal_bio import literal_entities
from .pilot import digest

VERSION = "literal-clock-date-es-v1"
_CLOCK = re.compile(r"a\s+las?\s+((?:[01]?[0-9]|2[0-3]):[0-5][0-9])", re.I)
_DAY = re.compile(r"el\s+((?:0?[1-9]|[12][0-9]|3[01])\s+de\s+(?:"+"|".join(MONTHS)+r")(?:\s+de\s+[0-9]{4})?)", re.I)


def revised(rows):
    if not rows or any(r["split"] not in {"train", "validation"} for r in rows):
        raise ValueError("Expected development records only")
    output = deepcopy(rows)
    rules, sources = Counter(), Counter()
    changed = 0
    for row in output:
        if (row["split"] != "train" or row.get("reviewed_by_human") is not False
                or "boundary_revision" in row or row["intent"] == "OUT_OF_SCOPE"):
            continue
        original = deepcopy(row["entities"])
        changes = []
        for entity in row["entities"]:
            label = entity["label"]
            value = entity["value"]
            source = row["source"]
            if source == "curated-es-v2/agreement" and label in ("TIME", "END_TIME"):
                match = _CLOCK.fullmatch(value)
            elif source in ("synthetic-family-repair-es-v1", "synthetic-rare-v2") and label == "DATE":
                match = _DAY.fullmatch(value)
                if match and re.search(r"\d{4}$", value) and not explicit_date(match[1]):
                    continue
            else:
                continue
            if not match:
                continue
            check(row["text"][entity["start"]:entity["end"]], value)
            changes.append(dict(label=label, previous_start=entity["start"], end=entity["end"]))
            entity.update(start=entity["start"] + match.start(1), value=match[1])
        if changes:
            checked(row)
            spans = [EntitySpan(e["start"], e["end"], e["label"]) for e in row["entities"]]
            literal_entities(row["text"], spans)
            row["boundary_revision"] = dict(version=VERSION, method="literal-prefix-removal",
                                              previous_sha256=digest(encode(original)), changes=changes)
            changed += 1
            rules.update(c["label"] for c in changes)
            sources[row["source"]] += 1
    return output, dict(version=VERSION, changed_rows=changed, by_label=rules, sources=sources)


def run():
    verify_current()
    rows, val = development()
    source = components()["secondary"]
    changed, report = revised(rows)
    check([r for r in changed if r["split"] == "validation"], val)
    train = [r for r in changed if r["split"] == "train"]
    check(len(train), 2929)
    for field in ("id", "group", "text", "intent", "split"):
        check([r[field] for r in changed], [r[field] for r in rows])
    check([r for r in changed if r.get("reviewed_by_human")], [r for r in rows if r.get("reviewed_by_human")])
    if ({r["group"] for r in train} & {r["group"] for r in val}
            or {_key(r["text"]) for r in train} & {_key(r["text"]) for r in val}):
        raise ValueError("Cross-split family or normalized text collision")
    version = save_version(ARTIFACTS / "frame-cycles", "development", encode(changed))
    report.update(parent_sha256=source["input_sha256"], dataset=version, train=len(train),
                  calibration_sha256=digest(encode(val)), human_review=False,
                  fitted=False, test_evaluated=False, holdout_evaluated=False, activated=False)
    save(DOCS / "EVIDENCIA-REVISION-BIO.json", report)
    print(report)


if __name__ == "__main__":
    run()
