"""Development-only, batch-one ONNX CPU profiling; no model activation."""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import platform
import statistics
import time
from unittest.mock import patch

import numpy as np
import onnx
import onnxruntime as ort

from .compact_features import load_features
from .curation import encode
from .integral_turn import components as verified_components
from .integral_turn import predictors, strategy
from . import compact_intents

ROOT = Path(__file__).resolve().parents[4]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def verified(path, expected):
    data = path.read_bytes()
    if sha(data) != expected:
        raise ValueError(f"Hash mismatch: {path}")
    return data


def validation_rows(path, input_sha256, expected):
    data = verified(path, input_sha256)
    all_rows = [json.loads(line) for line in data.decode("utf-8").splitlines() if line.strip()]
    if {row["split"] for row in all_rows} != {"train", "validation"}:
        raise ValueError("Unexpected development splits")
    rows = [row for row in all_rows if row["split"] == "validation"]
    if len(rows) != 139 or sha(encode(rows)) != expected:
        raise ValueError("Unexpected development validation partition")
    return rows


def peak_rss_bytes():
    if os.name != "nt":
        import resource
        value = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        return value if platform.system() == "Darwin" else value * 1024
    class Counters(ctypes.Structure):
        _fields_ = [("cb", ctypes.c_ulong), ("PageFaultCount", ctypes.c_ulong)] + [
            (name, ctypes.c_size_t) for name in ("PeakWorkingSetSize", "WorkingSetSize",
            "QuotaPeakPagedPoolUsage", "QuotaPagedPoolUsage", "QuotaPeakNonPagedPoolUsage",
            "QuotaNonPagedPoolUsage", "PagefileUsage", "PeakPagefileUsage")]
    counters = Counters()
    counters.cb = ctypes.sizeof(counters)
    ctypes.windll.kernel32.GetCurrentProcess.restype = ctypes.c_void_p
    ctypes.windll.psapi.GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong]
    if not ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.windll.kernel32.GetCurrentProcess(),
                                                   ctypes.byref(counters), counters.cb):
        raise OSError("GetProcessMemoryInfo failed")
    return counters.PeakWorkingSetSize


def session(graph):
    options = ort.SessionOptions()
    options.intra_op_num_threads = options.inter_op_num_threads = 1
    return ort.InferenceSession(graph, options, providers=["CPUExecutionProvider"])


def measure(graph, vectors, baseline=None):
    model = session(graph)
    # Warm up once; vectors were computed before the timed region.
    model.run(None, {"tfidf": vectors[0]})
    timings, outputs = [], []
    cpu = time.process_time()
    for vector in vectors:
        start = time.perf_counter_ns()
        output, = model.run(None, {"tfidf": vector})
        timings.append((time.perf_counter_ns() - start) / 1e6)
        if not np.isfinite(output).all():
            raise ValueError("Non-finite ONNX output")
        outputs.append(output)
    cpu = time.process_time() - cpu
    result = {"bytes": len(graph), "sha256": sha(graph), "examples": len(outputs),
              "latency_ms": {"median": statistics.median(timings),
                             "p95_nearest_rank": sorted(timings)[int(np.ceil(.95 * len(timings))) - 1]},
              "process_cpu_seconds": cpu, "process_peak_rss_bytes_cumulative": peak_rss_bytes()}
    if baseline is not None:
        a, b = np.concatenate(baseline), np.concatenate(outputs)
        result["parity_vs_fp32"] = {"changed_intents": int(np.count_nonzero(a.argmax(1) != b.argmax(1))),
                                    "max_abs_logit_error": float(np.max(np.abs(a - b)))}
    return result, outputs


def hybrid_models(components, *, fp32=False, threads=1):
    """Load the regular hybrid predictors, substituting verified FP32 ONNX only for comparison."""
    graphs = {}
    if fp32:
        for name, component in components.items():
            root = ROOT / ("ml/artifacts/weak" if name == "creation" else "ml/artifacts/frame-cycles")
            folder = root / component["directory"]
            int8 = verified(folder / "intent.int8.onnx", component["artifacts"]["intent.int8.onnx"])
            graphs[sha(int8)] = verified(folder / "intent.onnx", component["artifacts"]["intent.onnx"])
    original_classifier = compact_intents.quantized_classifier
    original_options = ort.SessionOptions

    def classifier(metadata, arrays, graph):
        return original_classifier(metadata, arrays, graphs[sha(graph)] if fp32 else graph)

    def options():
        value = original_options()
        value.intra_op_num_threads = threads
        return value

    # The production classifier sets one thread itself. Override its SessionOptions
    # through a proxy so the experiment changes only intra-op thread count.
    class OptionsProxy:
        def __init__(self):
            object.__setattr__(self, "value", options())
        def __setattr__(self, name, value):
            setattr(self.value, name, threads if name == "intra_op_num_threads" else value)
        def __getattr__(self, name):
            return getattr(self.value, name)

    # InferenceSession requires the native options object, so adapt at its boundary.
    original_session = ort.InferenceSession
    def create_session(graph, options, **kwargs):
        return original_session(graph, options.value, **kwargs)
    with patch.object(compact_intents, "quantized_classifier", classifier), \
            patch.object(ort, "SessionOptions", OptionsProxy), \
            patch.object(ort, "InferenceSession", create_session):
        return strategy(predictors(ROOT / "ml/artifacts", int8=True), literal=True)


def frame_signature(frame):
    return {key: frame.get(key) for key in ("status", "intent", "entities", "entity_source", "rule")}


def measure_hybrid(model, rows):
    directory, predict = model
    predict(directory, rows[0]["text"])
    timings, frames = [], []
    cpu = time.process_time()
    for row in rows:
        start = time.perf_counter_ns()
        frames.append(frame_signature(predict(directory, row["text"])))
        timings.append((time.perf_counter_ns() - start) / 1e6)
    return {"examples": len(frames), "latency_ms": {"median": statistics.median(timings),
            "p95_nearest_rank": sorted(timings)[int(np.ceil(.95 * len(timings))) - 1]},
            "process_cpu_seconds": time.process_time() - cpu,
            "process_peak_rss_bytes_cumulative": peak_rss_bytes()}, frames


def run():
    evidence = json.loads((ROOT / "docs/ml/EVIDENCIA-TITULOS-COLOQUIAL.json").read_text(encoding="utf-8"))
    components = verified_components()
    if set(components) != {"primary", "creation", "secondary"}:
        raise ValueError("Unexpected component set")
    primary = components["primary"]
    data_root = ROOT / "ml/artifacts/frame-cycles"
    rows = validation_rows(data_root / ("development-" + primary["input_sha256"][:16] + ".jsonl"),
                           primary["input_sha256"], evidence["validation_sha256"])
    result = {}
    for name, component in components.items():
        if component["validation_sha256"] != evidence["validation_sha256"]:
            raise ValueError("Validation hash mismatch")
        root = ROOT / ("ml/artifacts/weak" if name == "creation" else "ml/artifacts/frame-cycles")
        folder = root / component["directory"]
        artifacts = {key: verified(folder / key, value) for key, value in component["artifacts"].items()}
        verified(root / component["crf_directory"] / "entities.crfsuite", component["crf_sha256"])
        features = load_features(artifacts["subwords.json"], artifacts["subwords.npz"])
        vectors = [features(row["text"]) for row in rows]
        fp32, baseline = measure(artifacts["intent.onnx"], vectors)
        int8, _ = measure(artifacts["intent.int8.onnx"], vectors, baseline)
        try:
            from onnxruntime.transformers.float16 import convert_float_to_float16
            model = convert_float_to_float16(onnx.load_model_from_string(artifacts["intent.onnx"]),
                                            keep_io_types=True)
            graph = model.SerializeToString()
            fp16, _ = measure(graph, vectors, baseline)
            fp16["status"] = "MEASURED"
        except Exception as exc:
            fp16 = {"status": "FAILED", "error_type": type(exc).__name__, "error": str(exc)}
        result[name] = {"directory": component["directory"], "verified_hashes": component["artifacts"],
                        "verified_crf_sha256": component["crf_sha256"],
                        "fp32": fp32, "fp16": fp16, "int8": int8}
    hybrid = {}
    frames = {}
    for label, fp32, threads in (("fp32_1_thread", True, 1), ("int8_1_thread", False, 1),
                                 ("int8_2_threads", False, 2)):
        hybrid[label], frames[label] = measure_hybrid(hybrid_models(components, fp32=fp32, threads=threads), rows)
    for label in ("int8_1_thread", "int8_2_threads"):
        hybrid[label]["changed_frames_vs_fp32"] = sum(a != b for a, b in zip(frames["fp32_1_thread"], frames[label]))
    hybrid["int8_2_threads"]["changed_frames_vs_int8_1_thread"] = sum(
        a != b for a, b in zip(frames["int8_1_thread"], frames["int8_2_threads"]))
    return {"scope": "Development validation only; isolated ONNX intent heads and preloaded hybrid frame inference, not complete turn or end-to-end service.",
            "validation_count": len(rows), "validation_sha256": evidence["validation_sha256"],
            "test_evaluated": False, "holdout_evaluated": False, "activated": False,
            "environment": {"platform": platform.platform(), "machine": platform.machine(),
                            "processor": platform.processor(), "python": platform.python_version(),
                            "onnx": onnx.__version__, "onnxruntime": ort.__version__,
                            "provider": "CPUExecutionProvider", "threads": 1},
            "method": "139 batch-one graph calls after one warmup; features excluded; process CPU and cumulative peak RSS include other process work; no isolated per-format RAM measurement.",
            "arm64": ("Process machine reports ARM64; native execution is not independently verified."
                      if platform.machine().lower() in {"arm64", "aarch64"} else
                      "NOT RUN on an ARM64 process; this report does not establish native ARM64 performance."),
            "hybrid_method": "One warmup and 139 batch-one strategy(literal=True) calls per configuration; includes text features, ONNX, CRF and literal rules; excludes model loading, turn preparation and service. Sequential runs share a process; peak RSS is cumulative and not isolated. Two intra-op threads are an experiment, not a runtime change.",
            "hybrid": hybrid, "results": result}


def report_path(machine):
    architecture = machine.lower()
    if architecture in {"arm64", "aarch64"}:
        suffix = "ARM64"
    elif architecture in {"amd64", "x86_64"}:
        suffix = "AMD64"
    else:
        raise ValueError(f"Unsupported process architecture: {machine}")
    return ROOT / f"docs/ml/EVIDENCIA-PERFIL-CPU-{suffix}.json"


if __name__ == "__main__":
    report = run()
    report_path(report["environment"]["machine"]).write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
