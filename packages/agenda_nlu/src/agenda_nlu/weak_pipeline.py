"""Local, reproducible weak supervision; no network, authorization or publication."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from .corpus5000 import load_frozen_holdout, load_package, group_candidates, preview_split
from .grouped_split import SplitConfig
from .owner_approval import local_directory
from .weak_labels import label_row, TEMPLATE_VERSION, CATALOG
from .tokenizers import _tokens


def export(directory, *, links=(), contexts=None):
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    rows, origins = load_package()
    holdout_ids = load_frozen_holdout(rows)
    groups = group_candidates(rows, origins, links=links, contexts=contexts)
    config = SplitConfig("ML02-preview-v1",70,10,10,10)
    split = preview_split(rows, origins, groups, config, frozen_holdout_ids=holdout_ids)
    index = {key:dict(group=split.group_ids[key], split=split.assignments[key],
                      text_sha256=origins[key]["text_sha256"]) for key in rows}
    frozen = directory / "partitions.json"
    if frozen.exists() and json.loads(frozen.read_text("utf8")) != index:
        raise ValueError("Frozen assignments changed. Create a new version before training.")
    frozen.write_text(json.dumps(index, sort_keys=True), "utf8")
    counts, issues, intents, tags = Counter(), Counter(), Counter(), Counter()
    train_ids, lines = [], []
    with (directory / "weak.jsonl").open("w", encoding="utf8",newline="\n") as stream:
        for key, row in rows.items():
            result = label_row(row, origins[key])
            part = index[key]["split"]
            terms = list(_tokens(row["text"], "word"))
            starts, ends = {v[1] for v in terms}, {v[2] for v in terms}
            if any(s["start"] not in starts or s["end"] not in ends for s in result["entities"]):
                result["issues"].append("unaligned_word")
                result["eligible_single"] = False
            result.update(index[key], provenance=origins[key])
            stream.write(json.dumps(result, ensure_ascii=False)+"\n")
            issues.update(result["issues"])
            if not result["eligible_single"] or part=="holdout":
                continue
            plain = [{k:v for k,v in s.items() if k!="action"} for s in result["entities"]]
            entry = dict(id=key, text=row["text"], split=part, group=result["group"], intent=result["intents"][0],
                         entities=plain, source=TEMPLATE_VERSION, reviewed_by_human=False)
            lines.append(json.dumps(entry, ensure_ascii=False)+"\n")
            counts[part] += 1
            if part=="train":
                intents[entry["intent"]] += 1
                tags.update(s["label"] for s in plain)
    data = "".join(lines).encode()
    tmp = directory / "training.tmp"
    tmp.write_bytes(data)
    tmp.replace(directory / "training.jsonl")
    report = dict(source=TEMPLATE_VERSION, reviewed_by_human=False, count=len(rows),
                  assignment_sha256=sha256(frozen.read_bytes()).hexdigest(), training_sha256=sha256(data).hexdigest(),
                  groups=len(set(split.group_ids.values())), all_rows=dict(split.counts), single_action=dict(counts),
                  issues=dict(issues), train_intents=dict(intents), train_entities=dict(tags),
                  missing_intents=sorted(CATALOG["intents"].keys()-intents.keys()),
                  missing_entities=sorted(CATALOG["entities"].keys()-tags.keys()))
    (directory/"coverage.json").write_text(json.dumps(report,indent=2),"utf8")
    return report


if __name__=="__main__":
    print(json.dumps(export(local_directory()/"weak")))
