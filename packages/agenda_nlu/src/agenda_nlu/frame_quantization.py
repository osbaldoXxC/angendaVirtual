"""Reproducible, local-only per-tensor INT8 alternatives for a subword head."""
import copy
import json
from pathlib import Path
import re
import shutil
from tempfile import TemporaryDirectory

from .auto_pipeline import check, read, save
from .curation import encode
from .pilot import digest
from .subword_turn import load_predictor


def optimize(root, model, validation):
    """Try fixed quantization variants; return (verified derived report or None, evidence)."""
    import numpy as np
    import onnx
    import onnxruntime as ort
    from onnxruntime.quantization import QuantType, quantize_dynamic
    from .subword_intents import SubwordIntentModel, matrix

    root = Path(root)
    if not re.fullmatch(r"subword-[0-9a-f]{16}", model["directory"]):
        raise ValueError("Invalid classifier version")
    source = root / model["directory"]
    if source.resolve().parent != root.resolve():
        raise ValueError("Invalid classifier location")
    check(read(source / "report.json"), model)
    check(digest(encode(validation)), model["validation_sha256"])
    check(len(validation), model["validation_count"])
    if not validation or any(row["split"] != "validation" for row in validation):
        raise ValueError("Expected complete validation records")
    check(digest((root / ("development-" + model["input_sha256"][:16] + ".jsonl")).read_bytes()),
          model["input_sha256"])
    check(set(model["artifacts"]), {"intent.onnx", "intent.int8.onnx", "subwords.json", "subwords.npz"})
    for name, expected in model["artifacts"].items():
        path = source / name
        if path.resolve().parent != source.resolve():
            raise ValueError("Invalid artifact location")
        check(digest(path.read_bytes()), expected)
    directory, reference = load_predictor(root, model)
    baseline = SubwordIntentModel.load(directory)
    texts = [row["text"] for row in validation]
    values = matrix(baseline.vectorizers, texts).numpy()
    expected = baseline.logits(texts).detach().numpy()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1

    def scores(path):
        graph = onnx.load(str(path))
        onnx.checker.check_model(graph)
        session = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
        result = np.vstack([session.run(None, {"tfidf": row[None, :]})[0] for row in values])
        if not np.isfinite(result).all():
            raise ValueError("Invalid exported scores")
        return graph, result

    _, float_scores = scores(source / "intent.onnx")
    np.testing.assert_allclose(float_scores, expected, atol=1e-5, rtol=1e-5)
    check(int(np.sum(float_scores.argmax(1) != expected.argmax(1))), 0)
    evidence = {"source_directory": model["directory"], "source_fp32_sha256": model["artifacts"]["intent.onnx"],
                "validation_sha256": model["validation_sha256"], "validation_count": len(validation),
                "onnx": onnx.__version__, "onnxruntime": ort.__version__, "attempts": [],
                "test_evaluated": False, "holdout_evaluated": False, "activated": False}
    with TemporaryDirectory(dir=root) as tmp:
        stage = Path(tmp)
        # load_predictor applies its usual path and entity checks in this isolated root.
        shutil.copytree(root / model["crf_directory"], stage / model["crf_directory"])
        candidate = stage / model["directory"]
        shutil.copytree(source, candidate)
        for reduced in (False, True):
            attempt = {"per_channel": False, "reduce_range": reduced}
            evidence["attempts"].append(attempt)
            try:
                output = candidate / "intent.int8.onnx"
                quantize_dynamic(str(source / "intent.onnx"), str(output), weight_type=QuantType.QInt8,
                                 per_channel=False, reduce_range=reduced)
                graph, actual = scores(output)
                if not any(node.op_type == "MatMulInteger" for node in graph.graph.node):
                    raise ValueError("No quantized matrix multiplication")
                changed = int(np.sum(actual.argmax(1) != expected.argmax(1)))
                attempt.update(changed_intents=changed, max_logit_error=float(abs(actual - expected).max()),
                               int8_sha256=digest(output.read_bytes()))
                if changed:
                    attempt["result"] = "FAIL"
                    continue
                derived = copy.deepcopy(model)
                derived["exports"]["intent.int8.onnx"] = {
                    "bytes": output.stat().st_size, "validation_examples": len(validation),
                    "changed_intents": 0, "max_logit_error": attempt["max_logit_error"]}
                derived["artifacts"]["intent.int8.onnx"] = attempt["int8_sha256"]
                derived["quantization"] = {"source_directory": model["directory"],
                    "source_fp32_sha256": model["artifacts"]["intent.onnx"],
                    "per_channel": False, "reduce_range": reduced,
                    "onnx": onnx.__version__, "onnxruntime": ort.__version__}
                derived.pop("directory")
                derived["directory"] = "subword-" + digest(json.dumps(derived, sort_keys=True).encode())[:16]
                staged_version = stage / derived["directory"]
                candidate.rename(staged_version)
                candidate = staged_version
                compact_dir, compact = load_predictor(stage, derived, int8=True)
                differences = 0
                for text in texts:
                    left, right = reference(directory, text), compact(compact_dir, text)
                    left.pop("confidence")
                    right.pop("confidence")
                    differences += left != right
                attempt["changed_predictions"] = differences
                if differences:
                    attempt["result"] = "FAIL"
                    candidate.rename(stage / model["directory"])
                    candidate = stage / model["directory"]
                    continue
                save(candidate / "report.json", derived)
                target = root / derived["directory"]
                if target.exists():
                    check(read(target / "report.json"), derived)
                    for name, expected_hash in derived["artifacts"].items():
                        check(digest((target / name).read_bytes()), expected_hash)
                else:
                    candidate.rename(target)
                # Verify the final location and all runtime controls, too.
                load_predictor(root, derived, int8=True)
                attempt["result"] = "PASS"
                evidence["derived_directory"] = derived["directory"]
                return derived, evidence
            except (ValueError, RuntimeError, OSError, AssertionError) as exc:
                attempt.update(result="FAIL", error=f"{type(exc).__name__}: {exc}")
                if candidate.name != model["directory"] and candidate.exists():
                    candidate.rename(stage / model["directory"])
                    candidate = stage / model["directory"]
    return None, evidence
