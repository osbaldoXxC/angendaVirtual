"""Reproduce Linux ARM64 compatibility under Docker emulation on an AMD64 host."""
import hashlib
import json
import platform
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[3]
DOCS = ROOT / "docs/ml"


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def guest():
    from agenda_nlu import arm_profile as arm
    from agenda_nlu.isolated_profile import frame_hashes
    from agenda_nlu.integral_turn import interpret, predictors

    if platform.machine().lower() not in {"arm64", "aarch64"}:
        raise RuntimeError("Expected an ARM64 process")
    reference = read(DOCS / "EVIDENCIA-PERFIL-AISLADO-AMD64.json")
    specs = arm.verified_components()
    if reference["artifact_components"] != specs:
        raise ValueError("Component mismatch")
    sha = specs["primary"]["input_sha256"]
    artifacts = ROOT / "ml/artifacts"
    rows = arm.validation_rows(artifacts / "frame-cycles" / f"development-{sha[:16]}.jsonl",
                               sha, reference["validation_sha256"])
    reference_frames = reference["configurations"]["fp32_1_thread"]["frame_sha256"]
    mismatches = {}
    for label, (fp32, threads) in {"fp32": (True, 1), "int8": (False, 1), "int8_2_threads": (False, 2)}.items():
        model = arm.hybrid_models(specs, fp32=fp32, threads=threads)
        _, frames = arm.measure_hybrid(model, rows)
        mismatches[label] = sum(a != b for a, b in zip(reference_frames, frame_hashes(frames), strict=True))
    heads = {}
    for name, component in specs.items():
        folder = artifacts / ("weak" if name == "creation" else "frame-cycles") / component["directory"]
        files = {key: arm.verified(folder / key, value) for key, value in component["artifacts"].items()}
        features = arm.load_features(files["subwords.json"], files["subwords.npz"])
        vectors = [features(row["text"]) for row in rows]
        from onnxruntime.transformers.float16 import convert_float_to_float16
        fp32 = files["intent.onnx"]
        graph = convert_float_to_float16(arm.onnx.load_model_from_string(fp32), keep_io_types=True)
        _, expected = arm.measure(fp32, vectors)
        heads[name] = {}
        for label, data in (("fp16", graph.SerializeToString()), ("int8", files["intent.int8.onnx"])):
            measured, _ = arm.measure(data, vectors, expected)
            heads[name][label] = measured["parity_vs_fp32"]
    models = predictors(artifacts)
    probes = [("Consulta mis citas mañana", "candidate"),
              ("Consulta mis citas hoy y luego dime qué citas tengo mañana", "multiple"),
              ("Envía un correo personal a mi amiga", "unsupported"),
              ("Consulta mis citas hoy; envía un correo personal a mi amiga", "unsupported")]
    checks = []
    for phrase, expected in probes:
        result = interpret(phrase, models)
        ok = result["status"] == expected
        if expected == "multiple":
            ok &= [step["result"].get("candidate", {}).get("dateText")
                   for step in result.get("steps", [])] == ["hoy", "mañana"]
        elif expected == "candidate":
            ok &= result.get("candidate") == {"intent": "QUERY_EVENTS", "dateText": "mañana"}
        else:
            ok &= not ({"candidate", "steps"} & set(result))
        checks.append({"text": phrase, "expected": expected, "observed": result["status"], "passed": ok})
    return dict(machine=platform.machine(), python=platform.python_version(), onnxruntime=arm.ort.__version__,
                validation_sha256=reference["validation_sha256"], rows=len(rows), heads=heads,
                changed_frames_vs_amd64_fp32=mismatches, turns=checks)


def clock_frames():
    from agenda_nlu import arm_profile as arm
    from agenda_nlu.clock_turn import CRF_SHA, candidate_models, refined
    from agenda_nlu.integral_turn import interpret_with
    from agenda_nlu.isolated_profile import frame_hashes

    evidence = read(DOCS / "EVIDENCIA-HORA-INTEGRAL.json")
    trial = read(DOCS / "EVIDENCIA-SISTEMA-HORA.json")
    if (evidence["preferred_for_research"] != "corrected_clock"
            or evidence["replacement"]["crf_sha256"] != CRF_SHA
            or trial["diagnostics"]["diagnostic_sha256"] != evidence["diagnostic_sha256"]):
        raise ValueError("Unexpected research candidate")
    primary = arm.verified_components()["primary"]
    sha = primary["input_sha256"]
    artifacts = ROOT / "ml/artifacts"
    rows = arm.validation_rows(artifacts / "frame-cycles" / f"development-{sha[:16]}.jsonl",
                               sha, primary["validation_sha256"])
    models = candidate_models(artifacts)
    pair = refined(models)
    folder, predict = pair
    frames = [arm.frame_signature(predict(folder, row["text"])) for row in rows]
    probes = trial["diagnostics"]["cases"]
    probes += [["Consulta mis citas hoy; revisa si estoy libre mañana", None],
               ["Consulta mis citas hoy; envía un correo personal a mi amiga", None]]
    statuses, clocks = [], []
    for text, expected in probes:
        result = interpret_with(text, models, pair)
        statuses.append(result["status"])
        frames.append(result)
        if expected:
            frame = arm.frame_signature(predict(folder, text))
            frames.append(frame)
            start = text.index(expected)
            clocks.append([e for e in frame["entities"] if e["label"] == "TIME"] ==
                          [dict(label="TIME", text=expected, start=start, end=start + len(expected))])
    return dict(machine=platform.machine(), onnxruntime=arm.ort.__version__, python=platform.python_version(),
                hashes=frame_hashes(frames), validation_sha256=primary["validation_sha256"], rows=len(rows),
                crf_sha256=CRF_SHA, exact_clock=clocks, statuses=statuses)


def host(image, *, clock=False, requests=False):
    from agenda_nlu.integral_turn import components
    def docker(*args, **kwargs):
        return subprocess.check_output(["docker", *args], text=True, encoding="utf8", **kwargs).strip()

    engine = json.loads(docker("version", "--format", "{{json .Server}}"))
    if engine["Arch"] != "amd64" or engine["Os"] != "linux":
        raise ValueError("Use this emulation experiment only on a Linux AMD64 engine")
    info, = json.loads(docker("image", "inspect", image))
    if info["Architecture"] != "arm64" or info["Os"] != "linux" or info["Config"]["User"] != "65534:65534":
        raise ValueError("Unexpected guest image")
    with TemporaryDirectory(prefix="agenda-compat-") as tmp:
        def include(source):
            target = Path(tmp) / source.relative_to(ROOT)
            target.parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(source, target)
        include(Path(__file__).resolve())
        for file in ("EVIDENCIA-TITULOS-COLOQUIAL.json", "EVIDENCIA-PERFIL-AISLADO-AMD64.json"):
            include(DOCS / file)
        if clock or requests:
            from agenda_nlu.clock_turn import SHORT_TITLES, TRAIN_SHA
            include(DOCS / "EVIDENCIA-SISTEMA-HORA.json")
            include(DOCS / "EVIDENCIA-HORA-INTEGRAL.json")
            include(ROOT / "ml/artifacts/frame-cycles" / ("context-" + TRAIN_SHA[:16] + "-" + SHORT_TITLES)
                    / "entities.crfsuite")
        if requests:
            include(DOCS / "EVIDENCIA-CALIBRACION-INTEGRAL.json")
            include(DOCS / "EVIDENCIA-REFINAMIENTO-SOLICITUDES.json")
        for path in (ROOT / "packages/agenda_nlu/src/agenda_nlu").iterdir():
            if path.suffix in {".py", ".json"}:
                include(path)
        for name, spec in components().items():
            folder = ROOT / "ml/artifacts" / ("weak" if name == "creation" else "frame-cycles")
            for file in (*spec["artifacts"], "report.json"):
                include(folder / spec["directory"] / file)
            include(folder / spec["crf_directory"] / "entities.crfsuite")
            if name == "primary":
                include(folder / ("development-" + spec["input_sha256"][:16] + ".jsonl"))
        name = "agenda-arm-" + uuid4().hex
        try:
            raw = docker("run", "--rm", "--pull=never", "--platform=linux/arm64", "--name", name,
                         "--network=none", "--read-only", "--log-driver=none", "--cap-drop=ALL",
                         "--security-opt=no-new-privileges", "--tmpfs", "/sys/devices/system/cpu:ro,nosuid,nodev,noexec",
                         "--mount", f"type=bind,source={tmp},target=/work,readonly", "-e", "QEMU_CPU=cortex-a72",
                         info["Id"], "python", "/work/packages/agenda_nlu/experiments/docker_compat.py",
                         "--guest-requests" if requests else "--guest-clock" if clock else "--guest", timeout=300)
        except subprocess.TimeoutExpired:
            subprocess.run(["docker", "kill", name], check=False)
            raise
    result = json.loads(raw)
    if requests:
        reference = request_frames()
        if (reference["machine"].lower() not in {"amd64", "x86_64"}
                or result["machine"].lower() not in {"aarch64", "arm64"}):
            raise ValueError("Unexpected host or guest architecture")
        actual = result.pop("hashes")
        expected = reference["hashes"]
        result["mismatches_vs_amd64_int8"] = [i for i, (a, b) in enumerate(
            zip(expected, actual, strict=True)) if a != b]
        result["ordered_sha256"] = hashlib.sha256(json.dumps(actual).encode()).hexdigest()
        ok = not result["mismatches_vs_amd64_int8"] and all(result["checks"].values())
    elif clock:
        reference = clock_frames()
        if (reference["machine"].lower() not in {"amd64", "x86_64"}
                or result["machine"].lower() not in {"aarch64", "arm64"}):
            raise ValueError("Unexpected host or guest architecture")
        actual = result.pop("hashes")
        result["mismatches_vs_amd64_int8"] = [i for i, (a, b) in enumerate(
            zip(reference["hashes"], actual, strict=True)) if a != b]
        result["ordered_sha256"] = hashlib.sha256(json.dumps(actual).encode()).hexdigest()
        result["comparison"] = "139 validation frames followed by four incomplete creation turns and their frames, an own query batch and a mixed out-of-scope turn"
        ok = (len(actual) == 149 and not result["mismatches_vs_amd64_int8"]
              and result["exact_clock"] == [True] * 4
              and result["statuses"] == ["clarification_required"] * 4 + ["multiple", "unsupported"])
    else:
        ok = (not any(result["changed_frames_vs_amd64_fp32"].values())
              and not any(h["changed_intents"] for heads in result["heads"].values() for h in heads.values())
              and all(t["passed"] for t in result["turns"]))
    result.update(scope="EMULATED compatibility only. CPU topology hidden to avoid incompatible host CPU detection. No native performance claims.",
                  docker=engine["Version"], engine=engine["Arch"], image=info["Id"], qemu_cpu="cortex-a72",
                  source_sha256_lf=hashlib.sha256(Path(__file__).read_bytes().replace(b"\r\n", b"\n")).hexdigest(),
                  test_evaluated=False, holdout_evaluated=False, activated=False, passed=ok)
    filename = ("EVIDENCIA-SOLICITUDES-ARM64-EMULADA.json" if requests else
                "EVIDENCIA-HORA-ARM64-EMULADA.json" if clock else "EVIDENCIA-NLU-ARM64-EMULADA.json")
    (DOCS / filename).write_text(
        json.dumps(result, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf8")
    print(filename, ok)
    return 0 if ok else 1


if __name__ == "__main__":
    if sys.argv[1:] == ["--guest"]:
        print(json.dumps(guest(), allow_nan=False))
    elif sys.argv[1:] == ["--guest-clock"]:
        print(json.dumps(clock_frames(), allow_nan=False))
    elif sys.argv[1:] == ["--guest-requests"]:
        print(json.dumps(request_frames(), allow_nan=False))
    elif len(sys.argv) == 3 and sys.argv[2] == "--requests":
        sys.exit(host(sys.argv[1], requests=True))
    elif len(sys.argv) == 3 and sys.argv[2] == "--clock":
        sys.exit(host(sys.argv[1], clock=True))
    elif len(sys.argv) == 2:
        sys.exit(host(sys.argv[1]))
    else:
        sys.exit("Expected the name of a local ARM64 lab image")
