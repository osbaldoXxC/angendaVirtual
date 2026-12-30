"""Compare the actual CPU inference adapters. No test, holdout or live requests."""
import json
import os
import platform
import statistics
import subprocess
import sys
from time import perf_counter

from .auto_pipeline import check, read, save
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .subword_turn import load_predictor


def startup(*, refusals=False):
    elapsed = {"quoted_turn": [], "refusal_turn": []} if refusals else {"family_turn": [], "int8_turn": []}
    payload = json.dumps({"text": "Consulta mis citas de mañana"}).encode()
    for order in (tuple(elapsed), tuple(reversed(elapsed)), tuple(elapsed)):
        for variant in order:
            start = perf_counter()
            result = subprocess.run([sys.executable, "-P", "-s", "-B", "-m", "agenda_nlu." + variant],
                                    input=payload, capture_output=True, check=True, timeout=60,
                                    env={**os.environ, "PYTHONIOENCODING": "utf8"})
            elapsed[variant].append(round((perf_counter() - start)*1000))
            check(json.loads(result.stdout), {"status": "candidate",
                  "candidate": {"intent": "QUERY_EVENTS", "dateText": "mañana"}})
    return {k: dict(samples_ms=v, median_ms=statistics.median(v)) for k, v in elapsed.items()}


def compare(root, evidence):
    import numpy as np
    import onnxruntime as ort
    import torch
    from .compact_features import load_features
    from .curation import encode
    from .subword_intents import SubwordIntentModel, matrix

    torch.set_num_threads(1)
    directory, reference = load_predictor(root, evidence)
    other, compact = load_predictor(root, evidence, int8=True)
    check(directory, other)
    sha = evidence["input_sha256"]
    path = root / ("development-" + sha[:16] + ".jsonl")
    check(digest(path.read_bytes()), sha)
    validation = [r for r in read_lines(path) if r["split"] == "validation"]
    check(digest(encode(validation)), evidence["validation_sha256"])
    check(len(validation), evidence["validation_count"])
    features = load_features((directory/"subwords.json").read_bytes(), (directory/"subwords.npz").read_bytes())
    model = SubwordIntentModel.load(directory)
    peak_feature_error = peak_confidence_error = 0.
    for row in validation:
        text = row["text"]
        expected = matrix(model.vectorizers, [text]).numpy()
        actual = features(text)
        np.testing.assert_allclose(actual, expected, atol=1e-6, rtol=1e-6)
        peak_feature_error = max(peak_feature_error, float(abs(expected-actual).max()))
        left = reference(directory, text)
        right = compact(directory, text)
        gap = abs(left.pop("confidence") - right.pop("confidence"))
        peak_confidence_error = max(peak_confidence_error, gap)
        check(left, right)
    return dict(version=directory.name, onnxruntime=ort.__version__, numpy=np.__version__,
                python=platform.python_version(), platform=platform.system(), machine=platform.machine(),
                validation_count=len(validation), validation_sha256=evidence["validation_sha256"],
                int8_sha256=evidence["artifacts"]["intent.int8.onnx"], crf_sha256=evidence["crf_sha256"],
                max_feature_error=peak_feature_error, max_confidence_difference=peak_confidence_error,
                changed_intents_or_entities=0, test_evaluated=False, holdout_evaluated=False, activated=False)


def main():
    import argparse
    from pathlib import Path
    from .subword_turn import refusal_evidence
    parser = argparse.ArgumentParser()
    parser.add_argument("--refusals",action="store_true")
    args = parser.parse_args()
    docs = Path(__file__).resolve().parents[4] / "docs/ml"
    times = startup(refusals=args.refusals)
    evidence = refusal_evidence(docs) if args.refusals else read(docs / "EVIDENCIA-VALIDACION-FAMILIAS.json")["development"]
    result = compare(local_directory() / "weak", evidence)
    result.update(scope="Local CPU development. Fresh Python subprocess per query, including imports and IPC.",
                  startup=times)
    name = "EVIDENCIA-INFERENCIA-RECHAZO.json" if args.refusals else "EVIDENCIA-INFERENCIA-INT8.json"
    save(docs / name, result)
    print(result)


if __name__ == "__main__":
    main()
