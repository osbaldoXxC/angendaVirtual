"""Fresh-process comparison of hybrid frame inference on development validation only."""
import argparse
import hashlib
import json
import platform
import subprocess
import sys
import time
from pathlib import Path

from . import arm_profile as base

CONFIGS = {"fp32_1_thread": (True, 1), "int8_1_thread": (False, 1), "int8_2_threads": (False, 2)}


def frame_hashes(frames):
    return [hashlib.sha256(json.dumps(frame, ensure_ascii=False, sort_keys=True,
                                     separators=(",", ":"), allow_nan=False).encode("utf-8")).hexdigest()
            for frame in frames]


def child(label, launch_ns):
    fp32, threads = CONFIGS[label]
    evidence = json.loads((base.ROOT / "docs/ml/EVIDENCIA-TITULOS-COLOQUIAL.json").read_text(encoding="utf-8"))
    components = base.verified_components()
    if set(components) != {"primary", "creation", "secondary"}:
        raise ValueError("Unexpected component set")
    if any(c["validation_sha256"] != evidence["validation_sha256"] for c in components.values()):
        raise ValueError("Validation hash mismatch")
    primary = components["primary"]
    path = base.ROOT / "ml/artifacts/frame-cycles" / ("development-" + primary["input_sha256"][:16] + ".jsonl")
    rows = base.validation_rows(path, primary["input_sha256"], evidence["validation_sha256"])
    start = time.perf_counter()
    model = base.hybrid_models(components, fp32=fp32, threads=threads)
    load_seconds = time.perf_counter() - start
    startup_to_model_ready_seconds = (time.perf_counter_ns() - launch_ns) / 1e9
    measured, frames = base.measure_hybrid(model, rows)
    return {"configuration": label, "pid": __import__("os").getpid(), "machine": platform.machine(),
            "validation_sha256": evidence["validation_sha256"], "model_load_seconds": load_seconds,
            "startup_to_model_ready_seconds": startup_to_model_ready_seconds,
            "measurement": measured, "frame_sha256": frame_hashes(frames)}


def compare(children):
    reference = children["fp32_1_thread"]["frame_sha256"]
    if len(reference) != 139 or any(len(value["frame_sha256"]) != 139 for value in children.values()):
        raise ValueError("Unexpected frame count")
    if len({value["validation_sha256"] for value in children.values()}) != 1:
        raise ValueError("Validation partitions differ")
    if len({value["pid"] for value in children.values()}) != len(CONFIGS):
        raise ValueError("Configurations did not use separate processes")
    return {label: sum(a != b for a, b in zip(reference, result["frame_sha256"]))
            for label, result in children.items()}


def run():
    children = {}
    for label in CONFIGS:
        launch_ns = time.perf_counter_ns()
        process = subprocess.run([sys.executable, "-m", "agenda_nlu.isolated_profile", "--child", label, "--launch-ns", str(launch_ns)],
                                 capture_output=True, text=True, encoding="utf-8", check=True, timeout=180)
        elapsed = (time.perf_counter_ns() - launch_ns) / 1e9
        result = json.loads(process.stdout)
        if result["configuration"] != label or result["machine"] != platform.machine():
            raise ValueError("Unexpected child identity")
        result["process_wall_seconds_including_startup_and_measurement"] = elapsed
        children[label] = result
    parity = compare(children)
    return {"scope": "Development validation only; isolated fresh process per hybrid configuration; no complete turn or service.",
            "validation_count": 139, "validation_sha256": children["fp32_1_thread"]["validation_sha256"],
            "environment": {"machine": platform.machine(), "platform": platform.platform(),
                            "processor": platform.processor(), "python": platform.python_version(),
                            "onnx": base.onnx.__version__, "onnxruntime": base.ort.__version__,
                            "provider": "CPUExecutionProvider"},
            "method": "Sequential fresh processes; per-process peak RSS includes interpreter, imports, validation, model loading, warmup and 139 inferences. Startup to model ready is parent pre-launch to child model load completion, including imports and validation; model load excludes interpreter startup. Process wall includes all work. Frame hashes use canonical sorted-key UTF-8 JSON; parity compares each ordered hash against FP32.",
            "source_sha256_lf": {str(path.relative_to(base.ROOT)).replace("\\", "/"):
                hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()
                for path in (Path(__file__), Path(base.__file__))},
            "artifact_components": base.verified_components(),
            "command": "PYTHONPATH=packages/agenda_nlu/src python -m agenda_nlu.isolated_profile",
            "test_evaluated": False, "holdout_evaluated": False, "activated": False,
            "arm64": "Not measured" if platform.machine().lower() not in {"arm64", "aarch64"} else "Process reports ARM64; native execution not independently verified",
            "changed_frames_vs_fp32": parity, "configurations": children}


def report_path(machine):
    suffix = {"amd64": "AMD64", "x86_64": "AMD64", "arm64": "ARM64", "aarch64": "ARM64"}.get(machine.lower())
    if suffix is None:
        raise ValueError("Unsupported process architecture")
    return base.ROOT / f"docs/ml/EVIDENCIA-PERFIL-AISLADO-{suffix}.json"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--child", choices=CONFIGS)
    parser.add_argument("--launch-ns", type=int)
    args = parser.parse_args()
    if args.child:
        if args.launch_ns is None or args.launch_ns <= 0 or args.launch_ns > time.perf_counter_ns():
            parser.error("Valid parent launch timestamp required")
        print(json.dumps(child(args.child, args.launch_ns), ensure_ascii=False, allow_nan=False))
    else:
        report = run()
        report_path(report["environment"]["machine"]).write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
