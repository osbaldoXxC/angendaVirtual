"""Compare joint models using only a fixed internal partition of PR 60 train."""
from dataclasses import asdict
from pathlib import Path
from statistics import fmean, pstdev
from tempfile import TemporaryDirectory
import json

import numpy as np
import torch

from .auto_pipeline import check, read, save
from .bio_alignment import bio_ids_to_spans
from .family_folds import family_folds
from .frame_cycle import ROOT, DOCS, development
from .models import ModelConfig, create_model
from .pilot import digest
from .training_loss import joint_intent_bio_loss
from .validation_hybrid import score
from .weak_augmentation_experiment import check_isolation
from .weak_training import SEEDS, batch_for, decode, prepare

LAB = ROOT.parent / "colloquial"
PARENT = "c4f0bd1ea8ec7141f224e903b8455b7859b5159204ce9d69e65fe7176307b1fb"
GRID = [(arch, drop) for arch in ("bigru", "bilstm", "transformer") for drop in (.1, .3)]
RECIPE = dict(seeds=list(SEEDS), epochs=8, batch=64, lr=.006, weight_decay=.0001,
              embedding=32, hidden=32, layers=1, heads=4, feedforward=64, max_positions=96,
              selection="mean exact frames, then entity micro F1, then intent; no seed selection",
              torch=str(torch.__version__), grid=[list(x) for x in GRID], version=1)


def fingerprint(value):
    return digest(json.dumps(value, sort_keys=True, ensure_ascii=False).encode())


def partition():
    model = read(ROOT / "availability.json")["models"]["mean"]
    check(model["input_sha256"], PARENT)
    rows = development(ROOT, model)
    training = [r for r in rows if r.split == "train"]
    train, assess = family_folds(training, k=5)[0]
    check_isolation(train + assess)
    return train, assess


def batches(encoded, names):
    ordered = sorted(encoded, key=lambda item: len(item[2]))
    size = RECIPE["batch"]
    result = []
    for i in range(0, len(ordered), size):
        part = ordered[i:i+size]
        words, _, mask, intent, tags = batch_for(part, names)
        result.append((part, words, mask, intent, tags))
    return result


def decisions(part, intents, logits, names, tags):
    pairs = []
    missed = refused = 0
    for entry, intent, bio in zip(part, intents, logits, strict=True):
        row, tokens = entry[:2]
        predicted = names[int(intent)]
        missed += int(row.intent == "OUT_OF_SCOPE" and predicted != row.intent)
        refused += int(predicted == "OUT_OF_SCOPE" and predicted != row.intent)
        spans = () if predicted == "OUT_OF_SCOPE" else bio_ids_to_spans(
            row.text, tokens, decode(bio[:len(tokens)], tags), tags)
        pairs.append((row.intent == predicted, set(row.spans), set(spans)))
    return pairs, missed, refused


@torch.inference_mode()
def evaluate(model, valid, names, tags):
    model.eval()
    pairs = []
    missed = refused = 0
    for part, words, mask, _, _ in valid:
        il, tl, _ = model(words, mask)
        result, miss, false = decisions(part, il.argmax(1).tolist(), tl.numpy(), names, tags)
        pairs.extend(result)
        missed += miss
        refused += false
    return dict(score(pairs), missed_refusals=missed, false_refusals=refused)


def fit_one(identity, train, valid, names, tags):
    directory = LAB / ("joint-" + fingerprint(identity)[:24])
    if directory.is_symlink() or directory.resolve().parent != LAB.resolve():
        raise ValueError("Invalid checkpoint path")
    if directory.exists():
        report = read(directory / "metrics.json")
        check(report["identity"], identity)
        check(report["directory"], directory.name)
        check(digest((directory / "weights.npz").read_bytes()), report["sha256"])
        return report
    seed = identity["seed"]
    torch.manual_seed(seed)
    generator = torch.Generator().manual_seed(seed)
    model = create_model(identity["architecture"], ModelConfig(**identity["config"]))
    opt = torch.optim.AdamW(model.parameters(), lr=RECIPE["lr"], weight_decay=RECIPE["weight_decay"])
    for _ in range(RECIPE["epochs"]):
        model.train()
        for i in torch.randperm(len(train), generator=generator).tolist():
            _, words, mask, intent, target = train[i]
            opt.zero_grad(set_to_none=True)
            il, tl, _ = model(words, mask)
            loss = joint_intent_bio_loss(il, tl, intent, target, names)
            if not torch.isfinite(loss):
                raise ValueError("Non-finite training loss")
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1., error_if_nonfinite=True)
            opt.step()
    metrics = evaluate(model, valid, names, tags)
    with TemporaryDirectory(dir=LAB) as tmp:
        stage = Path(tmp) / "joint"
        stage.mkdir()
        target = stage / "weights.npz"
        np.savez_compressed(target, **{k: v.detach().numpy() for k, v in model.state_dict().items()})
        report = dict(identity=identity, directory=directory.name, sha256=digest(target.read_bytes()),
                      metrics=metrics, parameters=sum(p.numel() for p in model.parameters()))
        save(stage / "metrics.json", report)
        stage.rename(directory)
    return report


def sweep():
    check(SEEDS, (101, 202, 303, 404, 505))
    train, valid = partition()
    tokenizer, _, names, tags, data = prepare(train + valid)
    fit_batches = batches(data[:len(train)], names)
    eval_batches = batches(data[len(train):], names)
    design = dict(parent=PARENT, recipe=RECIPE, train=len(train), internal=len(valid),
                  fit_order=fingerprint([r.id for r in train]), excluded=fingerprint([r.id for r in valid]),
                  vocabulary=fingerprint(list(tokenizer.vocabulary)), labels=fingerprint([names, tags]),
                  source=digest(Path(__file__).read_bytes().replace(b"\r\n", b"\n")))
    key = fingerprint(design)
    save(LAB / ("design-" + key[:24] + ".json"), design)
    trials = []
    for arch, drop in GRID:
        cfg = ModelConfig(len(tokenizer.vocabulary), 0, len(names), len(tags), RECIPE["embedding"],
                          RECIPE["hidden"], RECIPE["layers"], drop, RECIPE["heads"],
                          RECIPE["feedforward"], RECIPE["max_positions"])
        runs = []
        for seed in SEEDS:
            identity = dict(design=key, architecture=arch, config=asdict(cfg), seed=seed)
            result = fit_one(identity, fit_batches, eval_batches, names, tags)
            runs.append(result)
            print(arch, drop, seed, result["metrics"]["exact_frames"], flush=True)
        summary = {}
        for metric in runs[0]["metrics"]:
            values = [r["metrics"][metric] for r in runs]
            summary[metric] = dict(mean=fmean(values), sd=pstdev(values))
        trials.append(dict(architecture=arch, dropout=drop, runs=runs, summary=summary))
    winner = max(trials, key=lambda t: tuple(t["summary"][k]["mean"] for k in
                 ("exact_frames", "entity_micro_f1", "intent_correct")))
    result = dict(design=design, trials=trials, selected=[winner["architecture"], winner["dropout"]],
                  external_validation_evaluated=False, test_evaluated=False, holdout_evaluated=False, activated=False)
    save(DOCS / "EVIDENCIA-ARQUITECTURAS-COLOQUIAL.json", result)
    print("Selected internal configuration", result["selected"])


if __name__ == "__main__":
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    LAB.mkdir(parents=True, exist_ok=True)
    lock = LAB / "sweep.lock"
    lock.touch(exist_ok=False)
    try:
        sweep()
    finally:
        lock.unlink()
