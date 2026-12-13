"""One local experimental cycle. No publication, action execution or automatic approval."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json

from .active_learning import read_state
from .blind_evaluation import evaluate
from .corpus5000 import BASE, ROWS
from .coverage_expansion import expand
from .owner_approval import local_directory, owner_key
from .pilot import digest, read_lines
from .selective_cli import decisions, prepare_next, write_round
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
        expand(stage/"coverage.json", stage/"training.jsonl", stage/"partitions.json",
               BASE/ROWS, stage/"augmentation.jsonl", stage/"expansion.json")
        for path in stage.iterdir():
            target = directory/path.name
            if target.exists():
                check(digest(path.read_bytes()), digest(target.read_bytes()))
        for path in stage.iterdir():
            if not (directory/path.name).exists():
                path.rename(directory/path.name)
    read_state(directory)
    return info


def models(d, info):
    from . import weak_training, weak_classic, weak_augmentation_experiment, weak_onnx
    dataset = info["training_sha256"]
    if not (d/"classic.json").exists():
        save(d/"classic.json", weak_classic.run(d))
    check(read(d/"classic.json")["training_sha256"], dataset)
    if not (d/"report.json").exists():
        if any((d/name).exists() for name in ("metadata.json","tensors.npz","train_scores.jsonl","started")):
            raise ValueError("Incomplete previous run. Do not repeat the test automatically.")
        (d/"started").touch(exist_ok=False)
        weak_training.run(d/"training.jsonl", d)
    report = read(d/"report.json")
    check(report["input_sha256"], dataset)
    aug = d/"augmentation-experiment"/"report.json"
    if not aug.exists():
        weak_augmentation_experiment.run(d, d/"augmentation.jsonl")
    extra = read(aug)
    check(extra["augmentation_sha256"], digest((d/"augmentation.jsonl").read_bytes()))
    check(extra["base_dataset_sha256"], dataset)
    check(extra["base_model_tensors_sha256"], digest((d/"tensors.npz").read_bytes()))
    if not (d/"onnx.json").exists():
        model, tags, examples = weak_onnx.validation_examples(d, d/"training.jsonl")
        parity = weak_onnx.export_and_compare(model, examples, tags, d/"model.onnx")
        parity["model_metadata_sha256"] = digest((d/"metadata.json").read_bytes())
        save(d/"onnx.json", parity)
    parity = read(d/"onnx.json")
    check(parity["model_metadata_sha256"], digest((d/"metadata.json").read_bytes()))
    check(parity["onnx_sha256"], digest((d/"model.onnx").read_bytes()))
    check(parity["intent_and_bio_decisions_match"], True)
    if not (d/"hybrid.json").exists():
        from .validation_hybrid import run as compare
        save(d/"hybrid.json", compare(d))
    comparison = read(d/"hybrid.json")
    check(comparison["input_sha256"], dataset)
    check(comparison["baseline_sha256"], digest((d/"tensors.npz").read_bytes()))
    return report["selected_configuration"]


def run():
    home = local_directory()
    d = home/"weak"
    d.mkdir(parents=True, exist_ok=True)
    lock = d/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        manifest = d/"artifacts.json"
        if manifest.exists():
            for name, sha in read(manifest).items():
                path = (d/name).resolve()
                if not path.is_relative_to(d.resolve()):
                    raise ValueError("Unexpected artifact location")
                check(digest(path.read_bytes()), sha)
        info = prepare(d)
        selected = models(d, info)
        files = ("metadata.json","tensors.npz","train_scores.jsonl","classic.json","report.json",
                 "model.onnx","onnx.json","hybrid.json","augmentation-experiment/report.json",
                 "augmentation-experiment/metadata.json","augmentation-experiment/tensors.npz")
        save(manifest, {name:digest((d/name).read_bytes()) for name in files})
        accepted, conflicts, invalid = decisions(d, Path.home()/"Downloads", owner_key(create=True))
        result = dict(configuration=selected, experimental=True, approved=len(accepted),
                      conflicts=conflicts, invalid_files=len(invalid))
        if not conflicts:
            result.update(prepare_next(d, accepted, conflicts))
            development = d/result["development"]["file"]
            if any(row["source"].startswith("owner/") for row in read_lines(development)):
                from .owner_fit import run as refit
                result["owner_fit"] = refit(d, development)["digest"]
            suffix = digest(json.dumps(sorted(accepted)).encode())[:12] if accepted else "5000"
            form = home/f"Revision-selectiva-{suffix}.html"
            if not form.exists():
                result["round"] = write_round(d, form, accepted)
            if form.exists():
                result["private_form"] = form.name
            result["blind"] = evaluate(d, accepted)
        save(d/"cycle.json", result)
        return result
    finally:
        lock.unlink()


if __name__ == "__main__":
    print(json.dumps(run(), ensure_ascii=False))
