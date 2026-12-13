"""Fixed-seed stability and an equal-weight linear ensemble on weak development only."""
from functools import partial
from statistics import fmean, pstdev

import numpy as np
import torch
from torch.nn.functional import cross_entropy

from .auto_pipeline import check, read, save
from .pilot import digest
from .owner_approval import local_directory
from .subword_experiment import DOCS, evaluate_frames, evaluate_probes, run
from .subword_intents import SubwordIntentModel, TEMPERATURES, fit
from .subword_turn import load_predictor
from .weak_training import SEEDS


def mean_head(models, validation):
    if not models or not validation or any(row.split != "validation" for row in validation):
        raise ValueError("Averaging requires fitted heads and development validation only")
    first = models[0]
    for model in models:
        check(model.names, first.names)
        check(model.profile, first.profile)
        check(model.weight.shape, first.weight.shape)
        for left, right in zip(model.vectorizers, first.vectorizers, strict=True):
            check(left.vocabulary_, right.vocabulary_)
            if not np.array_equal(left.idf_, right.idf_):
                raise ValueError("Different IDF weights")
    # All classifiers use the same basis. Their mean logits are another
    # single linear layer. Calibrate that layer only after averaging.
    weight = torch.stack([m.weight for m in models]).mean(dim=0)
    if not torch.isfinite(weight).all():
        raise ValueError("Invalid averaged parameters")
    combined = SubwordIntentModel(first.vectorizers, first.names, weight, 1., first.profile)
    logits = combined.logits([row.text for row in validation])
    truth = torch.tensor([first.names.index(row.intent) for row in validation])
    loss, temperature = min((cross_entropy(logits/t, truth).item(), t) for t in TEMPERATURES)
    combined.temperature = temperature
    return combined, {"temperature": temperature, "validation_nll": cross_entropy(logits, truth).item(),
                      "calibrated_validation_nll": loss}


def fit_seeds(training, validation, *, root, experiment):
    evidence = experiment["development"]
    config = experiment["selection"]["selected"]
    check(config, evidence["training"]["configuration"])
    check(config["fixed"], True)
    check(len(SEEDS), len(set(SEEDS)))
    anchor, _ = load_predictor(root, evidence)
    crf = root / evidence["crf_directory"]
    check(digest((crf/"entities.crfsuite").read_bytes()), evidence["crf_sha256"])
    texts = [r.text for r in validation]
    results, models, decisions = [], [], []
    for seed in SEEDS:
        if seed == config["seed"]:
            model = SubwordIntentModel.load(anchor)
            settings = evidence["training"]
        else:
            model, settings = fit(training, validation, **dict(config, seed=seed))
        models.append(model)
        predictions = model.predict(texts)
        decisions.append(predictions)
        metrics = evaluate_frames(crf, validation, predictions)
        probes = evaluate_probes(model)
        results.append(dict(seed=seed, intent_correct=metrics["intent_correct"], exact_frames=metrics["exact_frames"],
                            diagnostic_correct=probes["correct"], neural_refusals=probes["neural_refusals"],
                            guarded_refusals=probes["guarded_refusals"], temperature=model.temperature,
                            calibrated_validation_nll=settings["calibrated_validation_nll"]))
    combined, settings = mean_head(models, validation)
    summary = {}
    for field in ("intent_correct", "exact_frames", "diagnostic_correct", "neural_refusals",
                  "guarded_refusals", "calibrated_validation_nll"):
        values = [r[field] for r in results]
        summary[field] = {"mean": fmean(values), "population_sd": pstdev(values),
                          "min": min(values), "max": max(values)}
    settings.update(seeds=list(SEEDS), fixed_configuration={k:v for k,v in config.items() if k!="seed"},
                    members=results, variability=summary, member_crf=evidence["crf_directory"],
                    validation_disagreement=sum(len(set(col))!=1 for col in zip(*decisions, strict=True)))
    return combined, settings


def main():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory() / "weak"
    lock = root / "cycle.lock"
    lock.touch(exist_ok=False)
    try:
        comparison = read(DOCS / "EVIDENCIA-CORRECCION-ORIGINALES.json")
        experiment = read(DOCS / "EVIDENCIA-VALIDACION-FAMILIAS.json")
        check(experiment["development"]["input_sha256"], comparison["challenger"]["input_sha256"])
        check(experiment["development"]["validation_sha256"], comparison["validation_sha256"])
        trainer = partial(fit_seeds, root=root, experiment=experiment)
        result = run(root, comparison, trainer=trainer)
        save(DOCS / "EVIDENCIA-ESTABILIDAD-SEMILLAS.json", result)
        print(result["training"]["variability"], result["validation_frames"], result["diagnostics"]["correct"])
    finally:
        lock.unlink()


if __name__ == "__main__":
    main()
