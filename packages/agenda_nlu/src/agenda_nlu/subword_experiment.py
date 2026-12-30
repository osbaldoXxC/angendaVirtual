"""Local comparison using development data only. Never changes the active model."""
from collections import Counter
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import torch

from .auto_pipeline import check, read, save
from .baselines import CrfBaselineConfig, _features, _validate_bio
from .bio_alignment import bio_ids_to_spans
from .intent_probe import PROBES
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .curation import encode
from .fit_policy import entity_name, valid_recurrent
from .rejection_probe import CASES
from .scope_policy import rejects_request
from .subword_intents import SubwordIntentModel, fit, matrix
from .tokenizers import TokenSpan, _tokens
from .validation_hybrid import score
from .weak_training import load_records

DOCS = Path(__file__).resolve().parents[4] / "docs/ml"


def evaluate_frames(directory, validation, predictions):
    import pycrfsuite
    crf = (directory / "entities.crfsuite").read_bytes()
    check(digest(crf), read(directory / "hybrid.json")["crf_sha256"])
    tags = read(directory / "metadata.json")["tags"]
    config = CrfBaselineConfig(1, 2, 3, .1, .1, 40, True)
    tagger = pycrfsuite.Tagger()
    tagger.open_inmemory(crf)
    frames = []
    invalid_bio_predictions = empty_entity_misses = empty_frame_misses = 0
    try:
        for row, intent in zip(validation, predictions, strict=True):
            tokens = tuple(TokenSpan(word, start, end, 1) for word, start, end in _tokens(row.text, "word"))
            labels = tagger.tag([_features(tokens, i, config) for i in range(len(tokens))])
            if len(labels) != len(tokens):
                raise ValueError("Each token requires exactly one prediction")
            correct, expected = intent == row.intent, set(row.spans)
            try:
                _validate_bio(labels, frozenset(tags))
            except ValueError:
                invalid_bio_predictions += 1
                spans = ()
                # The shared scorer treats matching empty sets as exact.
                if not expected:
                    empty_entity_misses += 1
                    empty_frame_misses += int(correct)
            else:
                spans = bio_ids_to_spans(row.text, tokens, [tags[t] for t in labels], tags)
            frames.append((correct, expected, set() if intent == "OUT_OF_SCOPE" else set(spans)))
    finally:
        tagger.close()
    metrics = score(frames)
    if invalid_bio_predictions:
        metrics["invalid_bio_predictions"] = invalid_bio_predictions
        metrics["exact_entities"] -= empty_entity_misses
        metrics["exact_frames"] -= empty_frame_misses
        metrics["frame_accuracy"] = metrics["exact_frames"] / len(frames)
    return metrics


def export_heads(model, directory, validation):
    """Compare FP32 and dynamic INT8 on every validation input, one at a time."""
    import onnx
    import onnxruntime as ort
    from onnxruntime.quantization import QuantType, quantize_dynamic

    float_path = directory / "intent.onnx"
    quant_path = directory / "intent.int8.onnx"
    values = matrix(model.vectorizers, validation)
    layer = torch.nn.Linear(values.shape[1], len(model.names), bias=False).eval()
    with torch.no_grad():
        layer.weight.copy_(model.weight / model.temperature)
        torch.onnx.export(layer, values[:1], str(float_path), input_names=["tfidf"],
                          output_names=["logits"], opset_version=17, dynamo=False)
    quantize_dynamic(str(float_path), str(quant_path), weight_type=QuantType.QInt8, per_channel=True)
    expected = model.logits(validation).numpy()
    results = {}
    for path in (float_path, quant_path):
        graph = onnx.load(str(path))
        onnx.checker.check_model(graph)
        if path == quant_path and not any(node.op_type == "MatMulInteger" for node in graph.graph.node):
            raise ValueError("No quantized matrix multiplication")
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        session = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
        actual = np.vstack([session.run(None, {"tfidf": row[None, :]})[0] for row in values.numpy()])
        if not np.isfinite(actual).all():
            raise ValueError("Invalid exported scores")
        changed = int(np.sum(actual.argmax(1) != expected.argmax(1)))
        if path == float_path:
            np.testing.assert_allclose(actual, expected, atol=1e-5, rtol=1e-5)
            check(changed, 0)
        results[path.name] = {"bytes": path.stat().st_size, "validation_examples": len(values),
                              "changed_intents": changed, "max_logit_error": float(abs(actual - expected).max())}
    return results


def evaluate_probes(model):
    examples = [(intent, text) for intent, texts in PROBES.items() for text in texts]
    predictions = model.predict([text for _, text in examples])
    counts = Counter(expected for (expected, _), pred in zip(examples, predictions, strict=True)
                     if pred == expected)
    negative = model.predict(CASES)
    return {"correct": sum(counts.values()), "samples": len(examples),
            "correct_by_intent": {name: counts[name] for name in sorted(PROBES)},
            "rejection_cases": len(CASES), "neural_refusals": negative.count("OUT_OF_SCOPE"),
            "guarded_refusals": sum(rejects_request(text) or pred == "OUT_OF_SCOPE"
                                    for text, pred in zip(CASES, negative, strict=True))}


def choose_crf(root, evidence, validation, predictions, *, refined=None):
    """Compare both encoders on identical validation rows, including spans."""
    results = {}
    for key in ("baseline", "challenger") if refined is None else ("refined",):
        fingerprint = evidence[key]["input_sha256"] if key!="refined" else refined
        if len(fingerprint) != 64 or any(c not in "0123456789abcdef" for c in fingerprint):
            raise ValueError("Invalid CRF input fingerprint")
        if key=="refined":
            directory = root/entity_name(fingerprint)
        else:
            name = evidence[key].get("version","curated-"+fingerprint[:16])
            if not valid_recurrent(name,fingerprint):
                raise ValueError("Inconsistent historical CRF identity")
            directory = root/name
        if directory.resolve().parent!=root.resolve():
            raise ValueError("Invalid entity location")
        source = root / ("development-" + fingerprint[:16] + ".jsonl")
        check(digest(source.read_bytes()), fingerprint)
        check(read(directory / "hybrid.json")["input_sha256"], fingerprint)
        validation_bytes = encode([row for row in read_lines(source) if row["split"] == "validation"])
        check(digest(validation_bytes), evidence["validation_sha256"])
        results[directory.name] = evaluate_frames(directory, validation, predictions)
    selected = max(results, key=lambda name: results[name]["exact_frames"])
    return root / selected, results


def run(root, evidence, *, fit_options=None, trainer=fit, intent_source=None, refined_entities=False):
    fingerprint = evidence["challenger"]["input_sha256"] if intent_source is None else intent_source
    if len(fingerprint) != 64 or any(c not in "0123456789abcdef" for c in fingerprint):
        raise ValueError("Invalid input fingerprint")
    suffix = fingerprint[:16]
    source = root / ("development-" + suffix + ".jsonl")
    rows, actual = load_records(source, development_only=True)
    check(fingerprint, actual)
    # An intent-only expansion may reuse both earlier entity encoders.
    # Reject any change to the external validation before fitting anything.
    validation_bytes = encode([row for row in read_lines(source) if row["split"] == "validation"])
    check(digest(validation_bytes), evidence["validation_sha256"])
    examples = [(intent, text) for intent, texts in PROBES.items() for text in texts]
    check(digest(json.dumps(examples, ensure_ascii=False).encode()), evidence["probe_sha256"])
    training = [r for r in rows if r.split == "train"]
    validation = [r for r in rows if r.split == "validation"]
    texts = [r.text for r in validation]
    model, settings = trainer(training, validation, **(fit_options or {}))
    if fit_options:
        settings["configuration"] = fit_options
    with TemporaryDirectory(dir=root) as tmp:
        directory = Path(tmp) / "fit"
        directory.mkdir()
        model.save(directory)
        restored = SubwordIntentModel.load(directory)
        torch.testing.assert_close(model.logits(texts), restored.logits(texts))
        predictions = restored.predict(texts)
        crf, scores = choose_crf(root, evidence, validation, predictions,
                                 refined=actual if refined_entities else None)
        report = {
            "scope": "Weak validation and synthetic diagnostics only. No activation.",
            "input_sha256": actual, "crf_directory": crf.name,
            "crf_sha256": read(crf / "hybrid.json")["crf_sha256"],
            "crf_input_sha256": read(crf / "hybrid.json")["input_sha256"],
            "validation_sha256": evidence["validation_sha256"], "crf_comparison": scores,
            "torch": str(torch.__version__), "training": settings, "train_count": len(training),
            "validation_count": len(validation), "validation_frames": scores[crf.name],
            "false_refusals": sum(pred == "OUT_OF_SCOPE" and row.intent != pred
                                  for row, pred in zip(validation, predictions, strict=True)),
            "diagnostics": evaluate_probes(restored), "probe_sha256": evidence["probe_sha256"],
            "exports": export_heads(restored, directory, texts),
            "artifacts": {p.name: digest(p.read_bytes()) for p in sorted(directory.iterdir())},
            "test_evaluated": False, "holdout_evaluated": False, "activated": False,
        }
        version = digest(json.dumps(report, sort_keys=True).encode())[:16]
        target = root / ("subword-" + version)
        report["directory"] = target.name
        save(directory / "report.json", report)
        if target.exists():
            check(read(target / "report.json"), report)
            for name, expected in report["artifacts"].items():
                check(digest((target / name).read_bytes()), expected)
        else:
            directory.rename(target)
        return report


def main():
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--expand", action="store_true",
                        help="Generate scarce intent families and fit the recurrent comparator first")
    parser.add_argument("--recover", action="store_true",
                        help="Compare automatic train-only corrections in separate evidence files")
    args = parser.parse_args()
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory() / "weak"
    lock = root / "cycle.lock"
    lock.touch(exist_ok=False)
    try:
        evidence_path = DOCS / "EVIDENCIA-INTENCIONES-ESCASAS.json"
        output_path = DOCS / "EVIDENCIA-SUBPALABRAS.json"
        if args.recover:
            evidence_path = DOCS / "EVIDENCIA-CORRECCION-ORIGINALES.json"
            output_path = DOCS / "EVIDENCIA-SUBPALABRAS-CORREGIDAS.json"
        if args.expand or args.recover:
            from .rare_experiment import run as expand
            evidence = expand(root, recover=args.recover)
        else:
            evidence = read(evidence_path)
        report = run(root, evidence)
        if args.expand or args.recover:
            save(evidence_path, evidence)
        save(output_path, report)
    finally:
        lock.unlink()
    print(report["validation_frames"], report["diagnostics"]["correct"], report["exports"])


if __name__ == "__main__":
    main()
