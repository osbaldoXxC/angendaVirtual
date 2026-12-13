"""Train a rare-intent challenger from scratch without changing the selected cycle."""
from collections import Counter
import json
from pathlib import Path

import torch

from .auto_pipeline import check, current_model, models, read, save
from .corpus5000 import load_package
from .curation import checked, encode, save_version
from .intent_probe import probes, score_probes
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .rare_commands import add_rare_commands
from .rejection_probe import measure
from .weak_training import load_records


def development(root, cycle, baseline):
    short = cycle.get("short_experiment", {})
    selected = short.get("selected") is True
    info = short["data"] if selected else cycle["development"]
    source = root / info["file"]
    if source.resolve().parent != root.resolve():
        raise ValueError("Development path escaped local model store")
    check(digest(source.read_bytes()), info["sha256"])
    check(read(baseline / "report.json")["input_sha256"], info["sha256"])
    load_records(source, development_only=True)
    return list(read_lines(source))


def assess(directory, examples):
    frames = read(directory / "hybrid.json")
    parity = read(directory / "onnx.json")
    report = read(directory / "report.json")
    check(frames["input_sha256"], report["input_sha256"])
    check(frames["baseline_sha256"], digest((directory / "tensors.npz").read_bytes()))
    check(frames["crf_sha256"], digest((directory / "entities.crfsuite").read_bytes()))
    check(parity["onnx_sha256"], digest((directory / "model.onnx").read_bytes()))
    check(parity["weights"], frames["baseline_sha256"])
    check(parity["intent_and_bio_decisions_match"], True)
    return {
        "version": directory.name,
        "input_sha256": report["input_sha256"],
        "model_sha256": frames["baseline_sha256"],
        "validation": frames["neural_intent_crf_entities"],
        "validation_rows": frames["validation"],
        "neural_probe": score_probes(directory, examples),
        "rejection_probe": measure(directory),
        "onnx_parity_examples": parity["examples"],
    }


def run(root):
    baseline = current_model(root)
    rows = development(root, read(root / "cycle.json"), baseline)
    candidates, _ = load_package()
    for row in rows:
        checked(row)
    extra = add_rare_commands(rows, candidates)
    if not extra:
        raise ValueError("No eligible rare-intent families")
    for row in extra:
        if (row["split"] != "train" or row["reviewed_by_human"] is not False
                or not row["source"].startswith("synthetic-")):
            raise ValueError("Invalid synthetic provenance")
        checked(row)
    examples = probes([*rows, *extra, *candidates.values()])
    info = save_version(root, "development", encode(rows + extra))
    original_validation = [row for row in rows if row["split"] == "validation"]
    expanded_validation = [row for row in read_lines(root / info["file"]) if row["split"] == "validation"]
    check(encode(expanded_validation), encode(original_validation))
    challenger, configuration = models(root, info, baseline=baseline)
    prior_threads = torch.get_num_threads()
    try:
        torch.set_num_threads(1)
        reference = assess(baseline, examples)
        trial = assess(challenger, examples)
    finally:
        torch.set_num_threads(prior_threads)
    check(reference["validation_rows"], trial["validation_rows"])
    return {
        "scope": "Development only. Weak validation plus separate synthetic diagnostic prompts.",
        "configuration": configuration,
        "seed": read(challenger / "report.json")["selected_seed"],
        "calibration": read(challenger / "report.json")["calibration"],
        "added_train": len(extra),
        "added_families": len({row["group"] for row in extra}),
        "added_by_intent": dict(sorted(Counter(row["intent"] for row in extra).items())),
        "validation_sha256": digest(encode(original_validation)),
        "validation_support": dict(sorted(Counter(row["intent"] for row in original_validation).items())),
        "probe_sha256": digest(json.dumps(examples, ensure_ascii=False).encode()),
        "baseline": reference,
        "challenger": trial,
        "test_evaluated": False,
        "holdout_evaluated": False,
        "activated": False,
    }


def main():
    report = run(local_directory() / "weak")
    output = Path(__file__).resolve().parents[4] / "docs/ml/EVIDENCIA-INTENCIONES-ESCASAS.json"
    save(output, report)
    for name in ("baseline", "challenger"):
        result = report[name]
        print(name, result["version"], result["validation"],
              result["neural_probe"]["correct"], result["rejection_probe"])


if __name__ == "__main__":
    main()
