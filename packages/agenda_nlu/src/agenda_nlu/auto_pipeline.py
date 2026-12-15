"""One local experimental cycle. No publication, action execution or automatic approval."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json

from .active_learning import read_state
from .fit_policy import POLICY, recurrent_name, valid_recurrent
from .blind_evaluation import evaluate
from .owner_approval import local_directory, owner_key
from .pilot import digest
from .selective_cli import decisions, prepare_next, write_cycle_round
from .weak_pipeline import export


def read(path):
    return json.loads(path.read_text("utf8"))


def save(path, value):
    data = json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False).encode()
    tmp = path.with_suffix(".partial")
    tmp.write_bytes(data)
    tmp.replace(path)


def check(actual, expected):
    if actual != expected:
        raise ValueError("Experiment inputs or artifacts changed. Preserve the original and version the experiment.")


def prepare(directory):
    # Compare a fresh deterministic build before resuming any existing experiment.
    with TemporaryDirectory(dir=directory) as tmp:
        stage = Path(tmp)
        info = export(stage)
        for path in stage.iterdir():
            target = directory/path.name
            if target.exists():
                check(digest(path.read_bytes()), digest(target.read_bytes()))
        for path in stage.iterdir():
            if not (directory/path.name).exists():
                path.rename(directory/path.name)
    read_state(directory)
    return info


def current_model(directory):
    """Resolve only a verified local experimental model, never the legacy baseline."""
    version = read(directory/"cycle.json")["model"]
    if not valid_recurrent(version):
        raise ValueError("Invalid local model version")
    model = directory/version
    if model.resolve().parent != directory.resolve():
        raise ValueError("Invalid experiment directory")
    manifest = read(model/"artifacts.json")
    for name in ("metadata.json","tensors.npz"):
        check(digest((model/name).read_bytes()),manifest[name])
    return model


def models(directory, data, *, baseline=None):
    from . import weak_training, weak_onnx
    dataset = directory/data["file"]
    sha = digest(dataset.read_bytes())
    check(sha,data["sha256"])
    output = directory/recurrent_name(sha,baseline)
    if output.is_symlink() or output.resolve().parent!=directory.resolve():
        raise ValueError("Invalid model location")
    if not output.exists():
        with TemporaryDirectory(dir=directory) as tmp:
            stage = Path(tmp)/"fit"
            if baseline is None:
                weak_training.run(dataset,stage,development_only=True)
            else:
                from .short_experiment import train
                train(dataset,stage,baseline)
            summary = read(stage/"report.json")
            summary["training_policy"] = POLICY
            save(stage/"report.json",summary)
            stage.rename(output)
    report = read(output/"report.json")
    check(report["training_policy"],POLICY)
    check(report["input_sha256"],sha)
    check(report["test_weak_agreement"],None)
    if baseline is not None:
        check(report["base_input_sha256"],read(baseline/"report.json")["input_sha256"])
    artifacts = output/"artifacts.json"
    names = ("report.json","metadata.json","tensors.npz","train_scores.jsonl")
    hashes = {name:digest((output/name).read_bytes()) for name in names}
    if artifacts.exists():
        check(read(artifacts),hashes)
    else:
        save(artifacts,hashes)
    if not (output/"onnx.json").exists():
        model,tags,examples = weak_onnx.validation_examples(output,dataset)
        parity = weak_onnx.export_and_compare(model,examples,tags,output/"model.onnx")
        parity["weights"] = hashes["tensors.npz"]
        save(output/"onnx.json",parity)
    parity = read(output/"onnx.json")
    check(parity["weights"],hashes["tensors.npz"])
    check(parity["onnx_sha256"],digest((output/"model.onnx").read_bytes()))
    check(parity["intent_and_bio_decisions_match"],True)
    if not (output/"hybrid.json").exists():
        from .validation_hybrid import run as compare
        save(output/"hybrid.json",compare(output,source=dataset))
    hybrid = read(output/"hybrid.json")
    check(hybrid["input_sha256"],sha)
    check(hybrid["baseline_sha256"],hashes["tensors.npz"])
    check(hybrid["crf_sha256"],digest((output/"entities.crfsuite").read_bytes()))
    return output, report["selected_configuration"]


def run(*, compare_weighted=True):
    home = local_directory()
    d = home/"weak"
    d.mkdir(parents=True, exist_ok=True)
    lock = d/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        prepare(d)
        accepted, conflicts, invalid = decisions(d, Path.home()/"Downloads", owner_key(create=True))
        result = prepare_next(d,accepted,conflicts)
        model, selected = models(d,result["development"])
        from .short_experiment import build, wins
        original = model
        extended = build(d,result["development"])
        if extended["sha256"] != result["development"]["sha256"]:
            candidate, _ = models(d,extended,baseline=original)
            better = wins(read(original/"hybrid.json"),read(candidate/"hybrid.json"))
            result["short_experiment"] = dict(baseline=original.name,candidate=candidate.name,
                                             data=extended,selected=better)
            if better:
                model = candidate
        result.update(configuration=selected, model=model.name, experimental=True, approved=len(accepted),
                      conflicts=conflicts, invalid_files=len(invalid))
        if compare_weighted:
            from .weighted_experiment import run as weighted_compare
            comparison = weighted_compare(d, cycle=result)
            result["weighted_experiment"] = dict(identity=comparison["identity"],
                                                  baseline=comparison["baseline"],
                                                  challenger=comparison["challenger"],
                                                  artifact_hashes=comparison["artifact_hashes"],
                                                  artifact_directory=comparison["artifact_directory"],
                                                  experimental=True)
        round_result = write_cycle_round(d,home,accepted,scores=model/"train_scores.jsonl",curation=result)
        result["round"] = {k:v for k,v in round_result.items() if k != 'private_form'}
        if 'private_form' in round_result:
            result['private_form'] = round_result['private_form']
        # Fix a single baseline before looking at any blind metrics.
        reference = d/"blind-baseline-v2.json"
        if not reference.exists():
            save(reference,dict(model=original.name,artifacts=digest((original/"artifacts.json").read_bytes())))
        identity = read(reference)
        baseline = d/identity["model"]
        if baseline.resolve().parent!=d.resolve() or not baseline.name.startswith("curated-"):
            raise ValueError("Invalid blind baseline")
        check(digest((baseline/"artifacts.json").read_bytes()),identity["artifacts"])
        result["blind"] = evaluate(d,accepted,baseline=baseline)
        save(d/"cycle.json",result)
        return result
    finally:
        lock.unlink()


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--compare-weighted', action=argparse.BooleanOptionalAction, default=True, help='Compare a train-weighted candidate without activating it')
    args = parser.parse_args()
    print(json.dumps(run(compare_weighted=args.compare_weighted),ensure_ascii=False))
