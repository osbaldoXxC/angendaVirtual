"""Compare targeted synthetic expansion on identical held-out development families."""
from collections import Counter
import json

import torch

from .auto_pipeline import check, read, save
from .corpus5000 import load_package
from .coverage_repair import generate, deficits
from .coverage_templates import templates
from .curation import checked, encode, save_version
from .family_experiment import fold_predictions, summarize
from .family_folds import family_folds
from .intent_probe import PROBES, probes
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .rejection_probe import CASES
from .subword_experiment import DOCS, run
from .weak_training import load_records


def fixed_splits(originals, extra, selection):
    folds = family_folds(originals)
    ids = [[r.id for r in valid] for _,valid in folds]
    check(selection["folds_sha256"], digest(json.dumps(ids).encode()))
    check(selection["fold_sizes"], list(map(len, ids)))
    groups = {r.group for r in originals}
    existing = {r.id for r in originals}
    for r in extra:
        if r.split != "train" or r.group in groups or r.id in existing:
            raise ValueError("Synthetic family crosses the reference folds")
        existing.add(r.id)
    return [(train + extra, valid) for train,valid in folds]


def experiment(root):
    reference = read(DOCS/"EVIDENCIA-VALIDACION-FAMILIAS.json")
    selection = reference["selection"]
    options = selection["selected"]
    baseline, = [v for v in selection["comparisons"] if v["configuration"] == options]
    evidence = read(DOCS/"EVIDENCIA-CORRECCION-ORIGINALES.json")
    sha = reference["development"]["input_sha256"]
    check(sha, evidence["challenger"]["input_sha256"])
    if len(sha)!=64 or any(c not in "0123456789abcdef" for c in sha):
        raise ValueError("Invalid source identity")
    source = root / ("development-" + sha[:16] + ".jsonl")
    rows, actual = load_records(source, development_only=True)
    check(sha, actual)
    original = [checked(row) for row in read_lines(source)]
    selected = deficits(baseline["by_intent"])
    candidates, _ = load_package()
    guards = [*original, *candidates.values(), *(dict(text=t) for v in PROBES.values() for t in v),
              *(dict(text=t) for t in CASES)]
    extra, skipped = generate(templates(), selected, guards)
    if not extra:
        raise ValueError("No independent families available")
    probes([*original,*extra,*candidates.values()])
    info = save_version(root, "development", encode(original + extra))
    expanded, actual = load_records(root / info["file"], development_only=True)
    check(info["sha256"], actual)
    check(rows, expanded[:len(rows)])
    folds = fixed_splits([r for r in rows if r.split=="train"], expanded[len(rows):], selection)
    predictions, pairs = fold_predictions(folds, options)
    check(predictions.keys(), {r.id for r in rows if r.split=="train"})
    trial = summarize(pairs)
    check(trial["samples"], baseline["samples"])
    for label, result in trial["by_intent"].items():
        check(result["support"], baseline["by_intent"][label]["support"])
    final = run(root, evidence, fit_options=options, intent_source=actual)
    return dict(scope="Adaptive weak development comparison. Original fold IDs only, synthetic additions train only.",
                base_sha256=sha, folds_sha256=selection["folds_sha256"], selected_intents=selected,
                added_rows=len(extra), added_families=len({r["group"] for r in extra}),
                added_by_intent=dict(sorted(Counter(r["intent"] for r in extra).items())),
                skipped_families=skipped, baseline=baseline, trial=trial, development=final)


def main():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory() / "weak"
    lock = root / "cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = experiment(root)
        save(DOCS/"EVIDENCIA-AMPLIACION-POR-FAMILIAS.json", report)
        print(report["trial"]["macro_f1"], report["trial"]["missed_refusals"],
              report["development"]["validation_frames"], report["development"]["diagnostics"]["correct"])
    finally:
        lock.unlink()


if __name__ == "__main__":
    main()
