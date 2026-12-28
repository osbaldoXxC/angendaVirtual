"""Paired development cycles from PR 60. No runtime registration or blind scoring."""
from functools import partial
import json

import torch

from .auto_pipeline import check, read, save
from .civil_probe import probes as civil
from .context_entities import PROFILE, SHORT_TITLES
from .context_training import DOCS, build, development
from .corpus5000 import load_package
from .curation import encode, save_version
from .frame_availability import extend_availability
from .frame_data import prepare, extend_dialogue, refine_frames
from .frame_dialogue import diagnostic_texts
from .frame_probes import probes
from .frame_scope import EXTERNAL, extend_scope
from .intent_probe import PROBES
from .pilot import digest, read_lines
from .refined_experiment import store_entities
from .rejection_probe import CASES
from .scope_policy import require_training_scope
from .seed_experiment import fit_seeds
from .specialist_cache import require_development
from .subword_experiment import run
from .subword_turn import civil_evidence, load_predictor, refusal_evidence
from .weak_training import SEEDS

SOURCE = DOCS.parents[1] / "ml/artifacts/weak"
ROOT = SOURCE.parent / "frame-cycles"
BASE_SHA = "ccbecda22ccde263aa0267ed94446973fdb9c175f26788c4f0748e84eb0fdce4"


def read_snapshot(path):
    # Older Windows checkouts materialize the pinned LF JSONL as CRLF.
    data = path.read_bytes()
    if digest(data) != BASE_SHA:
        data = data.replace(b"\r\n", b"\n")
    check(digest(data), BASE_SHA)
    return data


def inputs():
    base = civil_evidence(DOCS, refusal_evidence(DOCS), short_titles=True)
    check(base["input_sha256"], BASE_SHA)
    load_predictor(SOURCE, base, int8=True)
    path = SOURCE / f"development-{BASE_SHA[:16]}.jsonl"
    original = read_snapshot(path)
    save_version(ROOT, "development", original)
    development(ROOT, base)
    rows = list(read_lines(ROOT / path.name))
    package, _ = load_package()
    guards = [r["text"] for r in package.values()]
    guards.extend(r["text"] for r in probes([*rows, *package.values()]))
    guards.extend(r["text"] for short in (False, True) for r in civil(short=short))
    guards.extend(t for texts in PROBES.values() for t in texts)
    guards.extend(CASES)
    guards.extend(EXTERNAL)
    guards.extend(diagnostic_texts())
    return base, rows, guards


def fit_cycle(base, rows):
    version = save_version(ROOT, "development", encode(rows))
    sha = version["sha256"]
    parsed = development(ROOT, dict(base, input_sha256=sha))
    store_entities(ROOT, parsed, sha)
    config = base["training"]["configuration"]
    check(tuple(SEEDS), (101, 202, 303, 404, 505))
    check(config["seed"], SEEDS[-1])
    evidence = read(DOCS / "EVIDENCIA-CORRECCION-ORIGINALES.json")
    train = partial(run, ROOT, evidence, intent_source=sha, refined_entities=True)
    # Use the same train-only vocabulary and fixed training recipe as the parent.
    anchor = train(fit_options=config)
    print("Anchor", anchor["directory"], anchor["validation_frames"], flush=True)
    experiment = {"development": anchor, "selection": {"selected": config}}
    result = {"anchor": anchor,
              "mean": train(trainer=partial(fit_seeds, root=ROOT, experiment=experiment))}
    profiles = {}
    for profile in (PROFILE, SHORT_TITLES):
        folder = build(ROOT, anchor, parsed, profile=profile)
        profiles[profile] = dict(crf_profile=profile, crf_directory=folder.name,
                                 crf_sha256=read(folder / "hybrid.json")["crf_sha256"])
    return dict(dataset=version, models=result, profiles=profiles)


def stages(rows, guards):
    for name, transform in (("frames", prepare), ("dialogue", extend_dialogue),
                            ("refined", refine_frames), ("scope", extend_scope),
                            ("availability", extend_availability)):
        updated, changes = transform(rows, guards)
        if len(updated) <= len(rows):
            raise ValueError("No new training families")
        rows = updated
        yield name, rows, changes


def checked_cycle(path, base, data, changes):
    cycle = read(path)
    check(cycle["changes"], changes)
    sha = digest(encode(data))
    check(cycle["dataset"]["sha256"], sha)
    models = cycle["models"]
    config = base["training"]["configuration"]
    check(models["anchor"]["training"]["configuration"], config)
    check(models["mean"]["training"]["seeds"], list(SEEDS))
    check(models["mean"]["training"]["fixed_configuration"],
          {k: v for k, v in config.items() if k != "seed"})
    parsed = development(ROOT, dict(base, input_sha256=sha))
    require_training_scope(r for r in parsed if r.split == "train")
    count = sum(r.split == "train" for r in parsed)
    for head in ("anchor", "mean"):
        model = models[head]
        require_development(model)
        check(model["input_sha256"], sha)
        check(model["crf_input_sha256"], sha)
        check(model["train_count"], count)
        check(model["validation_count"], base["validation_count"])
        check(model["exports"]["intent.int8.onnx"]["validation_examples"], base["validation_count"])
        check(model["validation_sha256"], base["validation_sha256"])
        check(model["torch"], str(torch.__version__))
        payload = {k: v for k, v in model.items() if k != "directory"}
        check(model["directory"], "subword-" + digest(json.dumps(payload, sort_keys=True).encode())[:16])
        folder, _ = load_predictor(ROOT, model)
        check(read(folder / "report.json"), model)
        for filename in ("intent.int8.onnx", "intent.onnx"):
            check(digest((folder / filename).read_bytes()), model["artifacts"][filename])
    for profile in (PROFILE, SHORT_TITLES):
        overrides = cycle["profiles"][profile]
        check(set(overrides), {"crf_profile", "crf_directory", "crf_sha256"})
        check(overrides["crf_profile"], profile)
        load_predictor(ROOT, dict(models["anchor"], **overrides))
    check(set(cycle["profiles"]), {PROFILE, SHORT_TITLES})
    check(set(models), {"anchor", "mean"})
    return cycle


def campaign():
    base, rows, guards = inputs()
    for name, data, changes in stages(rows, guards):
        path = ROOT / (name + ".json")
        if path.exists():
            checked_cycle(path, base, data, changes)
            print("Verified checkpoint", name, flush=True)
            continue
        print(name, changes, flush=True)
        step = fit_cycle(base, data)
        save(path, dict(step, changes=changes))


if __name__ == "__main__":
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    ROOT.mkdir(parents=True, exist_ok=True)
    lock = ROOT / "campaign.lock"
    lock.touch(exist_ok=False)
    try:
        campaign()
    finally:
        lock.unlink()
