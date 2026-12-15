"""Repeat the recurrent comparison after curation without changing the running candidate."""
from pathlib import Path

from .auto_pipeline import check, models, read, save
from .curation import encode, prepare
from .owner_approval import local_directory, owner_key
from .pilot import digest, read_lines
from .selective_cli import decisions
from .weak_training import CONFIGS, SEEDS


def compare(root, accepted, conflicts):
    cycle = prepare(root, accepted, conflicts, version="curated-es-v3")
    data = cycle["development"]
    rows = read_lines(root/data["file"])
    validation = encode([r for r in rows if r["split"]=="validation"])
    docs = Path(__file__).resolve().parents[4]/"docs/ml"
    check(digest(validation),read(docs/"EVIDENCIA-VALIDACION-FAMILIAS.json")["development"]["validation_sha256"])
    directory, chosen = models(root, data)
    report = read(directory/"report.json")
    check(report["seeds"],list(SEEDS))
    check(sorted(report["runs"]),sorted(name for name,_,_ in CONFIGS))
    for runs in report["runs"].values():
        check(len(runs),len(SEEDS))
    parity = read(directory/"onnx.json")
    hybrid = read(directory/"hybrid.json")
    details = dict(scope="Weak development only; no publication or independent evaluation",
                   curation=cycle["version"], counts=cycle["selected"], exclusions=cycle["excluded_reasons"],
                   development=data, validation_sha256=digest(validation), model=directory.name,
                   seeds=report["seeds"], validation_mean_loss=report["validation_mean_loss"],
                   selected_configuration=chosen, selected_seed=report["selected_seed"],
                   calibration=report["calibration"], neural=hybrid["neural"],
                   hybrid=hybrid["neural_intent_crf_entities"], invalid_crf=hybrid["invalid_crf_neural_fallbacks"],
                   onnx_examples=parity["examples"], onnx_parity=parity["intent_and_bio_decisions_match"],
                   test_evaluated=False, holdout_evaluated=False, activated=False)
    # The original report is the frozen control for the paired loss experiment.
    details["training_policy"] = report["training_policy"]
    save(docs/"EVIDENCIA-RECURRENTE-REFINADA-R1.json",details)
    return details


def main():
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        accepted, conflicts, _ = decisions(root,Path.home()/"Downloads",owner_key())
        print(compare(root, accepted, conflicts))
    finally:
        lock.unlink()


if __name__=="__main__":
    main()
