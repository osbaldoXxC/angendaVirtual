"""Offline comparison of a fixed joint BiGRU checkpoint and its ONNX heads."""
from collections import Counter
from pathlib import Path
from statistics import fmean, pstdev
from tempfile import TemporaryDirectory

import numpy as np
import onnx
import onnxruntime as ort
from onnxruntime.quantization import QuantType, quantize_dynamic
import torch

from .auto_pipeline import check, read, save
from .colloquial_cycle import candidate_path, datasets
from .colloquial_sweep import LAB, fingerprint
from .curation import encode
from .frame_cycle import DOCS, ROOT, checked_cycle, development
from .models import ModelConfig, create_model
from .pilot import digest
from .weak_training import decode, prepare


class Single(torch.nn.Module):
    """Batch size one, unpadded. Validate against the original packed network."""
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, words):
        states, _ = self.model.encoder(self.model.embedding(words))
        return self.model.intent_head(states.mean(1)), self.model.tag_head(states)


def restore(report, root):
    identity = report["identity"]
    check(identity["architecture"], "bigru")
    check(identity["config"]["dropout"], .1)
    check(identity["seed"], 505)
    check(report["directory"], "joint-" + fingerprint(identity)[:24])
    path = root / report["directory"] / "weights.npz"
    if path.resolve().parent.parent != root.resolve() or path.is_symlink() or path.parent.is_symlink():
        raise ValueError("Unexpected checkpoint location")
    check(report, read(path.parent / "metrics.json"))
    check(digest(path.read_bytes()), report["sha256"])
    model = create_model("bigru", ModelConfig(**identity["config"]))
    with np.load(path, allow_pickle=False) as state:
        model.load_state_dict({name: torch.from_numpy(state[name]) for name in state}, strict=True)
    return model.eval()


def decision(outputs, names, tags):
    intent, bio = outputs
    if not np.isfinite(intent).all() or not np.isfinite(bio).all():
        raise ValueError("Non-finite logits")
    label = names[int(intent[0].argmax())]
    return label, [] if label == "OUT_OF_SCOPE" else decode(bio[0], tags)


def compare(path, reference, names, tags, *, integer_heads):
    graph = onnx.load(str(path))
    onnx.checker.check_model(graph)
    operators = Counter(n.op_type for n in graph.graph.node)
    check(operators["GRU"], 1)
    check(operators["MatMulInteger"], integer_heads)
    if integer_heads == 1:
        check([n.name for n in graph.graph.node if n.op_type == "MatMul"], ["/tag_head/MatMul"])
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
    intents = frames = 0
    error = 0.
    for words, original in reference:
        actual = session.run(None, {"words": words})
        for a, b in zip(original, actual, strict=True):
            check(a.shape, b.shape)
            if not integer_heads:
                np.testing.assert_allclose(a, b, atol=1e-5, rtol=1e-5)
            error = max(error, float(np.abs(a-b).max()))
        a, b = decision(original, names, tags), decision(actual, names, tags)
        intents += int(a[0] != b[0])
        frames += int(a != b)
    if not integer_heads:
        check(frames, 0)
    return dict(sha256=digest(path.read_bytes()), bytes=path.stat().st_size,
                integer_matmuls=operators["MatMulInteger"], max_logit_error=error,
                changed_intents=intents, changed_frames=frames, parity="FAIL" if frames else "PASS")


def export(model, data, names, tags, directory):
    reference = []
    # The exporter reuses the last validation input and needs a normal tensor.
    with torch.no_grad():
        for row, _, tokens, *_ in data:
            check(row.split, "validation")
            words = torch.tensor([tokens], dtype=torch.long)
            il, tl, _ = model(words, torch.ones_like(words, dtype=torch.bool))
            reference.append((words.numpy(), (il.numpy(), tl.numpy())))
    path = directory / "joint.onnx"
    torch.onnx.export(Single(model).eval(), (words,), str(path), dynamo=False, opset_version=17,
                      input_names=["words"], output_names=["intent", "bio"],
                      dynamic_axes={"words": {1: "tokens"}, "bio": {1: "tokens"}})
    result = {"fp32": compare(path, reference, names, tags, integer_heads=0)}
    for channel in (True, False):
        label = "per_channel" if channel else "per_tensor"
        target = directory / (label + ".int8.onnx")
        quantize_dynamic(str(path), str(target), weight_type=QuantType.QInt8,
                         op_types_to_quantize=["MatMul", "Gemm"], per_channel=channel)
        result[label] = compare(target, reference, names, tags, integer_heads=2)
    # Keep the structured BIO decoder in float when a small shift changes spans.
    target = directory / "intent_only.int8.onnx"
    quantize_dynamic(str(path), str(target), weight_type=QuantType.QInt8,
                     op_types_to_quantize=["MatMul", "Gemm"], per_channel=True,
                     nodes_to_exclude=["/tag_head/MatMul"])
    result["intent_only"] = compare(target, reference, names, tags, integer_heads=1)
    return result


def run():
    base, _, rows, delta, _ = datasets()
    cycle = checked_cycle(candidate_path(rows), base, rows, delta)
    refit = read(LAB / "refit.json")
    check(refit["dataset_sha256"], digest(encode(rows)))
    records = development(ROOT, cycle["models"]["mean"])
    tokenizer, _, names, tags, encoded = prepare(records)
    check(list(tokenizer.vocabulary), refit["vocabulary"])
    check(list(names), refit["names"])
    check(tags, refit["tags"])
    data = [part for part in encoded if part[0].split == "validation"]
    check(len(data), base["validation_count"])
    check([r["identity"]["seed"] for r in refit["runs"]], [101, 202, 303, 404, 505])
    selected = refit["runs"][-1]
    check(selected["identity"]["design"], fingerprint(refit["design"]))
    check(refit["design"]["dataset_sha256"], refit["dataset_sha256"])
    for flag in ("test_evaluated", "holdout_evaluated", "activated"):
        check(refit[flag], False)
    model = restore(selected, LAB)
    output = LAB / ("onnx-mixed-" + selected["sha256"][:24])
    with TemporaryDirectory(dir=LAB) as tmp:
        stage = Path(tmp) / "graphs"
        stage.mkdir()
        result = export(model, data, names, tags, stage)
        if output.exists():
            for path in stage.iterdir():
                check(digest((output / path.name).read_bytes()), digest(path.read_bytes()))
        else:
            stage.rename(output)
    summary = {}
    for key in selected["metrics"]:
        values = [r["metrics"][key] for r in refit["runs"]]
        summary[key] = dict(mean=fmean(values), sd=pstdev(values))
    report = dict(scope="One unpadded utterance. INT8 linear heads or intent alone. GRU remains FP32.",
                  refit=dict(design=refit["design"], runs=refit["runs"], summary=summary),
                  checkpoint=selected["sha256"], seed=505, validation_sha256=base["validation_sha256"],
                  validation_count=len(data), onnx=onnx.__version__, onnxruntime=ort.__version__,
                  torch=str(torch.__version__), results=result, test_evaluated=False,
                  holdout_evaluated=False, activated=False)
    save(DOCS / "EVIDENCIA-BIGRU-ONNX.json", report)
    print(result)


if __name__ == "__main__":
    torch.set_num_threads(1)
    run()
