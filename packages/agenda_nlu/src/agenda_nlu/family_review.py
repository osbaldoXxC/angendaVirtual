"""Rank weak labels from predictions made without their family, never from test."""
from collections import Counter
import json
from pathlib import Path

import torch

from .active_learning import private_form, read_state, check_links
from .auto_pipeline import check, read
from .curation import encode, save_version
from .family_experiment import summarize, fold_predictions
from .family_folds import family_folds
from .owner_approval import local_directory, owner_key
from .pilot import digest, read_lines
from .selective_cli import decisions
from .subword_experiment import DOCS
from .weak_training import load_records


def score_families(training, selection):
    folds = family_folds(training)
    ids = [[row.id for row in valid] for _, valid in folds]
    check(selection["folds_sha256"], digest(json.dumps(ids).encode()))
    config = selection["selected"]
    scores, pairs = fold_predictions(folds, config)
    check(scores.keys(), {r.id for r in training})
    comparison, = [entry for entry in selection["comparisons"] if entry["configuration"] == config]
    check(dict(configuration=config, **summarize(pairs)), comparison)
    return scores


def data(root):
    report = read(DOCS / "EVIDENCIA-VALIDACION-FAMILIAS.json")
    model = report["development"]
    check(report["selection"]["selected"], model["training"]["configuration"])
    sha = model["input_sha256"]
    if len(sha) != 64 or any(c not in "0123456789abcdef" for c in sha):
        raise ValueError("Invalid data fingerprint")
    path = root / ("development-" + sha[:16] + ".jsonl")
    rows, actual = load_records(path, development_only=True)
    check(actual, sha)
    check(read(DOCS / "EVIDENCIA-CORRECCION-ORIGINALES.json")["challenger"]["input_sha256"], sha)
    scores = score_families([r for r in rows if r.split == "train"], report["selection"])
    return finalize(root, path, sha, scores)


def finalize(root, path, sha, scores):
    stored = save_version(root, "family-scores", encode([dict(id=k, **scores[k]) for k in sorted(scores)]))
    check(digest(path.read_bytes()), sha)
    development = [r for r in read_lines(path) if r["split"] == "train"]
    check(scores.keys(), {r["id"] for r in development})
    return dict(scores=stored, **prepare_form(root, development, scores))


def prepare_form(root, development, scores):
    from .family_review_rows import family_payload
    candidates, index, weak = read_state(root)
    key = owner_key(create=True)
    approved, conflicts, _ = decisions(root, Path.home() / "Downloads", key)
    blocked = set(approved) | set(conflicts) | set(read(root / "cycle.json")["conflicts"])
    payload = family_payload(candidates, index, weak, development, scores, blocked)
    payload["partition"] = digest((root / "partitions.json").read_bytes())
    for row in payload["rows"]:
        identity = row["id"]
        if row["blind"]:
            check(index[identity]["split"], "holdout")
            check(row["draft"], None)
            check(row["scenario"], "")
            continue
        check(index[identity]["split"], "train")
        draft = dict(row["draft"], id=identity, text_sha256=row["sha"], guide_version=payload["version"],
                     reviewer_id="titular", split_required=row["split_required"],
                     context=dict(mode="standalone", previous_id=None))
        check_links(draft, candidates[identity], candidates, index, payload["catalog"])
    result = Counter("independent" if r["blind"] else "active" for r in payload["rows"])
    if payload["rows"]:
        html = private_form(payload, key).encode()
        output = root.parent / ("Revision-familias-" + digest(html)[:16] + ".html")
        if output.is_symlink() or output.resolve().parent != root.parent.resolve():
            raise ValueError("Invalid private review location")
        if output.exists():
            check(html, output.read_bytes())
        else:
            with output.open("xb") as stream:
                stream.write(html)
        return dict(result, private_form=output.name)
    return {"remaining": 0}


def main():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory() / "weak"
    lock = root / "cycle.lock"
    lock.touch(exist_ok=False)
    try:
        print(data(root))
    finally:
        lock.unlink()


if __name__ == "__main__":
    main()
