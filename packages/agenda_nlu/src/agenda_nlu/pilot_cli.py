"""Review with one JSONL file offline. The optional compare command only compares legacy submissions."""
import argparse
import json
from pathlib import Path

from .pilot import candidates, compare, digest, progress, read_review
from .semantic_catalog import load_catalog


def guide_version(catalog):
    normalized = json.dumps(catalog, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return "ml02-bio-v1/" + digest(normalized.encode())


def render(rows, catalog):
    payload = dict(rows=[dict(row, sha=digest(row["text"].encode())) for row in rows.values()],
                   version=guide_version(catalog), catalog=catalog)
    data = json.dumps(payload, ensure_ascii=False).replace("<", "\\u003c").replace("&", "\\u0026")
    return Path(__file__).with_name("review.html").read_text("utf-8").replace("__PILOT__", data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("form", "status", "bio", "compare"))
    parser.add_argument("--batch", type=Path, action="append", default=[])
    parser.add_argument("--review", type=Path, action="append", default=[])
    parser.add_argument("--output", type=Path)
    parser.add_argument("--new-only", action="store_true", help="Review only the final appended batch")
    args = parser.parse_args()
    allowed = {"form": (0,), "status": (0, 1), "bio": (1,), "compare": (2,)}
    if len(args.review) not in allowed[args.action]:
        parser.error("Incorrect number of --review files")
    if args.action in {"form", "bio", "compare"} and args.output is None:
        parser.error("--output is required")
    catalog = load_catalog()
    rows = candidates(*args.batch)
    if args.new_only:
        if not args.batch or args.action == "status":
            parser.error("--new-only requires --batch and form, bio or compare")
        prior = candidates(*args.batch[:-1])
        rows = {k: v for k, v in rows.items() if k not in prior}
    reviews = [read_review(p, rows, catalog, guide_version(catalog)) for p in args.review]
    if args.action == "form":
        result = render(rows, catalog)
    elif args.action == "bio":
        result = "".join(json.dumps(dict(id=k, text_sha256=reviews[0][0][k].text_sha256,
                                          training_approved=False, **item), ensure_ascii=False) + "\n"
                         for k, item in reviews[0][1].items())
    else:
        report = (compare(*reviews) if args.action == "compare"
                  else progress(rows, catalog, reviews[0][1] if reviews else None))
        result = json.dumps(report, indent=2, ensure_ascii=False)
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as file:
            file.write(result)
    else:
        print(result)


if __name__ == "__main__":
    main()
