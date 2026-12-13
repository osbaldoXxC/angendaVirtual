"""Build selective review rounds and apply explicit owner corrections by partition."""
import argparse
from collections import Counter
from pathlib import Path
import json

from .active_learning import read_state, review_payload, private_form, verify_selective
from .owner_approval import local_directory, owner_key
from .pilot import digest, read_lines


def decisions(directory, inbox, key):
    """Accept partial approvals. Never resolve inconsistent versions by modification time."""
    accepted, conflicts, invalid = {}, set(), []
    for path in sorted(inbox.glob("Agenda-ML-selectiva*.json")):
        if path.is_symlink() or not path.is_file():
            continue
        try:
            records = verify_selective(path, directory, key)
        except (OSError, ValueError, KeyError, TypeError, AttributeError, OverflowError):
            invalid.append(path.name)
            continue
        for identity, record in records.items():
            if identity in accepted:
                fields = ("intents","entities","context","flags","split_required")
                if any(record.get(k)!=accepted[identity].get(k) for k in fields):
                    conflicts.add(identity)
                    continue
            accepted[identity] = record
    for identity in conflicts:
        accepted.pop(identity, None)
    for identity in accepted:
        seen = set()
        while identity in accepted:
            if identity in seen:
                raise ValueError("Cycle between reviewed dialogue turns")
            seen.add(identity)
            identity = accepted[identity]["context"]["previous_id"]
    return accepted, sorted(conflicts), invalid


def write_round(directory, output, reviewed):
    if output.exists() or output.suffix.lower() != ".html" or any(
            (folder/".git").exists() for folder in output.resolve().parents):
        raise ValueError("Use a fresh private HTML path outside version control")
    payload = review_payload(directory, directory/"train_scores.jsonl", frozenset(reviewed))
    if not payload["rows"]:
        return {"remaining":0}
    html = private_form(payload,owner_key(create=True))
    with output.open("x", encoding="utf8") as stream:
        stream.write(html)
    blind = sum(row["blind"] for row in payload["rows"])
    return dict(active=len(payload["rows"])-blind, independent=blind,
                reasons=dict(Counter(k for row in payload["rows"] for k in row["reasons"])))


def prepare_next(directory, accepted, conflicts):
    """Replace weak targets only for signed train rows. Retain complex and blind cases apart."""
    rows, index, weak = read_state(directory)
    if conflicts:
        raise ValueError("Resolve incompatible owner files before preparing the next model")
    singles = {item["id"]:item for item in read_lines(directory/"training.jsonl")
               if item["split"] != "test"}
    blind, complex_rows = [], []
    for identity, record in sorted(accepted.items()):
        split = index[identity]["split"]
        if record["reviewed_by_human"] is not True or split!=record["split"]:
            raise ValueError("Invalid decision scope")
        if split == "holdout":
            blind.append(record)
            continue
        if split != "train":
            raise ValueError("Cannot alter validation or test")
        singles.pop(identity, None)
        if (len(record["intents"]) != 1 or record["context"]["mode"] != "standalone"
                or {"negative","ambiguous","correction"} & set(record["flags"])):
            complex_rows.append(record)
            continue
        singles[identity] = dict(id=identity, text=rows[identity]["text"], split="train",
                                 group=index[identity]["group"], intent=record["intents"][0],
                                 entities=[{k:v for k,v in e.items() if k!="action"} for e in record["entities"]],
                                 reviewed_by_human=True, source="owner/"+record["approval_sha256"])
    synthetic = list(read_lines(directory/"augmentation.jsonl"))
    known_groups = {item["group"] for item in index.values()}
    used = {v["text"].casefold().strip() for v in rows.values()}
    for entry in synthetic:
        text = entry["text"].casefold().strip()
        if (entry["split"] != "train" or entry["group"] in known_groups or entry["id"] in index
                or entry["id"] in singles or text in used or entry["reviewed_by_human"] is not False):
            raise ValueError("Synthetic expansion violates source isolation")
        singles[entry["id"]] = entry
        used.add(text)
    result = {}
    for name, values in (("development", list(singles.values())), ("owner-dialogue",complex_rows),
                         ("independent-reference",blind)):
        body = "".join(json.dumps(v,ensure_ascii=False,sort_keys=True)+"\n" for v in values).encode()
        path = directory/(name+"-"+digest(body)[:16]+".jsonl")
        if path.exists() and path.read_bytes()!=body:
            raise ValueError("Version collision")
        if not path.exists():
            with path.open("xb") as stream:
                stream.write(body)
        result[name] = dict(file=path.name, rows=len(values), sha256=digest(body))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action",choices=["inbox","form","prepare"])
    parser.add_argument("--directory",type=Path,default=local_directory()/"weak")
    parser.add_argument("--inbox",type=Path,default=Path.home()/"Downloads")
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    approved, conflicts, invalid = decisions(args.directory,args.inbox,owner_key(create=args.action=="form"))
    result = dict(approved=len(approved), conflicts=conflicts, invalid=invalid)
    if args.action=="form":
        if not args.output:
            parser.error("Provide --output")
        result.update(write_round(args.directory,args.output,approved))
    if args.action=="prepare":
        result.update(prepare_next(args.directory, approved, conflicts))
    print(json.dumps(result,ensure_ascii=False))


if __name__=="__main__":
    main()
