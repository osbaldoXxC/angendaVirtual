"""Train-only grouped model selection followed by an isolated development comparison."""
from collections import Counter
import json

import torch

from .auto_pipeline import check, read, save
from .family_folds import family_folds
from .owner_approval import local_directory
from .pilot import digest
from .subword_experiment import DOCS, run
from .subword_intents import fit
from .weak_training import load_records


def summarize(pairs):
    actual = Counter(a for a, b in pairs)
    predicted = Counter(b for a, b in pairs)
    correct = Counter(a for a, b in pairs if a == b)
    if not actual or predicted.keys() - actual.keys():
        raise ValueError("Incomplete fold coverage")
    refusal = "OUT_OF_SCOPE"
    return {
        "samples": len(pairs), "correct": sum(correct.values()),
        "macro_f1": sum(2*correct[k]/(actual[k]+predicted[k]) for k in sorted(actual))/len(actual),
        "missed_refusals": actual[refusal]-correct[refusal],
        "false_refusals": predicted[refusal]-correct[refusal],
        "by_intent": {k: dict(support=actual[k], predicted=predicted[k], correct=correct[k])
                      for k in sorted(actual)},
    }


def fold_predictions(folds, config):
    scores = {}
    pairs = []
    for train, valid in folds:
        model, _ = fit(train, valid, out_of_fold=True, **config)
        with torch.inference_mode():
            logits = model.logits([row.text for row in valid])
            top = logits.softmax(dim=1).topk(2, dim=1).values.tolist()
            predictions = logits.argmax(dim=1).tolist()
        for row, (first, second), label in zip(valid, top, predictions, strict=True):
            if row.id in scores:
                raise ValueError("Duplicate out-of-fold prediction")
            intent = model.names[label]
            scores[row.id] = dict(intent=intent, confidence=first, margin=first-second)
            pairs.append((row.intent, intent))
    return scores, pairs


def compare(training, *, collect=None):
    folds = family_folds(training)
    fold_ids = [[r.id for r in valid] for _, valid in folds]
    check(sorted(i for ids in fold_ids for i in ids), sorted(r.id for r in training))
    results = []
    predictions = []
    for profile in ("original", "prefix"):
        for balance in (False, True):
            config = dict(profile=profile, balance=balance, epochs=20, fixed=True, seed=505)
            scores, pairs = fold_predictions(folds, config)
            predictions.append(scores)
            results.append(dict(configuration=config, **summarize(pairs)))
    chosen = max(results, key=lambda score: (score["macro_f1"], -score["missed_refusals"],
                                              -score["false_refusals"], score["correct"]))
    if collect is not None:
        collect.update(predictions[results.index(chosen)])
    return dict(fold_sizes=list(map(len, fold_ids)), folds_sha256=digest(json.dumps(fold_ids).encode()),
                comparisons=results, selected=chosen["configuration"])


def main():
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--review", action="store_true", help="Generate a private owner review from held-out families")
    args = parser.parse_args()
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory() / "weak"
    lock = root / "cycle.lock"
    lock.touch(exist_ok=False)
    try:
        evidence = read(DOCS / "EVIDENCIA-CORRECCION-ORIGINALES.json")
        fingerprint = evidence["challenger"]["input_sha256"]
        if len(fingerprint) != 64 or any(c not in "0123456789abcdef" for c in fingerprint):
            raise ValueError("Invalid development fingerprint")
        rows, actual = load_records(root / ("development-" + fingerprint[:16] + ".jsonl"),
                                    development_only=True)
        check(actual, fingerprint)
        scores = {}
        selection = compare([r for r in rows if r.split == "train"], collect=scores)
        report = run(root, evidence, fit_options=selection["selected"])
        save(DOCS / "EVIDENCIA-VALIDACION-FAMILIAS.json",
             {"selection": selection, "development": report})
        print(selection["selected"], report["validation_frames"], report["diagnostics"]["correct"])
        if args.review:
            from .family_review import finalize
            print(finalize(root, root / ("development-" + fingerprint[:16] + ".jsonl"), fingerprint, scores))
    finally:
        lock.unlink()


if __name__ == "__main__":
    main()
