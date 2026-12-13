"""Build selective review rounds and apply explicit owner corrections by partition."""
import argparse
from collections import Counter
from pathlib import Path
import json

from .active_learning import review_payload, private_form, verify_selective
from .owner_approval import local_directory, owner_key
from .curation import prepare as prepare_next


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


def write_round(directory, output, reviewed, *, scores=None):
    if output.exists() or output.suffix.lower() != ".html" or any(
            (folder/".git").exists() for folder in output.resolve().parents):
        raise ValueError("Use a fresh private HTML path outside version control")
    if scores is None:
        from .auto_pipeline import current_model
        scores = current_model(directory)/"train_scores.jsonl"
    payload = review_payload(directory, scores, frozenset(reviewed))
    if not payload["rows"]:
        return {"remaining":0}
    html = private_form(payload,owner_key(create=True))
    with output.open("x", encoding="utf8") as stream:
        stream.write(html)
    blind = sum(row["blind"] for row in payload["rows"])
    return dict(active=len(payload["rows"])-blind, independent=blind,
                reasons=dict(Counter(k for row in payload["rows"] for k in row["reasons"])))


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
