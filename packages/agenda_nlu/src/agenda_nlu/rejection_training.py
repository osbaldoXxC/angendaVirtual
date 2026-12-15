"""Paired recurrent comparison. Only the rejection supervision policy changes."""
from collections import Counter
from pathlib import Path

from .auto_pipeline import check, models, read, save
from .curation import encode
from .fit_policy import POLICY, valid_recurrent
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .weak_training import load_records

DOCS = Path(__file__).resolve().parents[4]/"docs/ml"


def experiment(root):
    reference = read(DOCS/"EVIDENCIA-RECURRENTE-REFINADA.json")
    source = reference["development"]
    sha = source["sha256"]
    check(valid_recurrent(reference["model"],sha),True)
    check(source["file"],"development-"+sha[:16]+".jsonl")
    path = root/source["file"]
    check(path.resolve().parent,root.resolve())
    rows, actual = load_records(path,development_only=True)
    check(actual,sha)
    check(digest(encode([r for r in read_lines(path) if r["split"]=="validation"])),
          reference["validation_sha256"])
    original = root/reference["model"]
    check(original.resolve().parent,root.resolve())
    check(digest((original/"report.json").read_bytes()),read(original/"artifacts.json")["report.json"])
    base = read(original/"report.json")
    check(base["input_sha256"],sha)
    for key in ("selected_seed","selected_configuration"):
        check(reference[key],base[key])
    counts = Counter(r.intent for r in rows if r.split=="train")
    if not counts["OUT_OF_SCOPE"] or any(r.spans for r in rows if r.intent=="OUT_OF_SCOPE"):
        raise ValueError("Invalid rejection data")
    candidate, config = models(root,source,baseline=original)
    report = read(candidate/"report.json")
    frames = read(candidate/"hybrid.json")
    check(config,base["selected_configuration"])
    check(report["selected_seed"],base["selected_seed"])
    check(frames["train"],sum(counts.values()))
    check(frames["entity_train"],frames["train"]-counts["OUT_OF_SCOPE"])
    return dict(scope="Paired weak validation. Same seed, architecture and development data.",
                policy=POLICY, input_sha256=sha,validation_sha256=reference["validation_sha256"],
                baseline=original.name,candidate=candidate.name,seed=report["selected_seed"],
                configuration=config,train=frames["train"],entity_train=frames["entity_train"],
                refusal_only=counts["OUT_OF_SCOPE"],validation=frames["validation"],
                neural_before=reference["neural"],neural_after=frames["neural"],
                hybrid_before=reference["hybrid"],hybrid_after=frames["neural_intent_crf_entities"],
                calibration=report["calibration"],onnx=read(candidate/"onnx.json"),
                test_evaluated=False,holdout_evaluated=False,activated=False)


def main():
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = experiment(root)
        save(DOCS/"EVIDENCIA-RECHAZO-AISLADO.json",report)
        print(report["refusal_only"],report["entity_train"],report["neural_after"],report["hybrid_after"])
    finally:
        lock.unlink()


if __name__=="__main__":
    main()
