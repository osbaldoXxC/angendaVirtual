"""Explicit local clock candidate. Authorization and all writes remain outside Python."""
import json
import sys

from .auto_pipeline import check, read
from .clock_boundary import refine_clock
from .context_entities import SHORT_TITLES
from .crf_inference import with_crf_entities
from .integral_turn import ROOT, components, interpret_with, model_files, strategy, validate_payload
from .subword_turn import load_predictor
from .literal_bio import tags
from .pilot import digest

CRF_SHA = "5d27744b477960758e55056a242508f27039b94ffe710cf9036d067795ad578d"
TRAIN_SHA = "b15bcdcdbe3987154bbb27a8616912ccf56df38b91a4cc7c9dffcaeae8b0ddc1"


def verified_decoder(report, artifacts):
    spec = report["decoder"]
    check(spec["profile"], SHORT_TITLES)
    check(spec["directory"], "context-" + TRAIN_SHA[:16] + "-" + SHORT_TITLES)
    check(spec["crf_sha256"], CRF_SHA)
    check(report["dataset"]["sha256"], TRAIN_SHA)
    root = artifacts / "frame-cycles"
    if root.resolve().parent != artifacts.resolve():
        raise ValueError("Invalid clock artifact root")
    folder = root / spec["directory"]
    path = folder / "entities.crfsuite"
    if folder.resolve().parent != root.resolve() or path.resolve().parent != folder.resolve():
        raise ValueError("Invalid clock decoder location")
    raw = path.read_bytes()
    check(digest(raw), CRF_SHA)
    return raw


def refined(models):
    directory, predictor = strategy(models, literal=True)

    def predict(selected, text):
        return refine_clock(text, predictor(selected, text))

    return directory, predict


def replace_creation(models, raw):
    directory, creation = models['creation']
    def predict(selected, text):
        frame = creation(selected, text)
        if frame.get('status') != 'experimental_candidate' or frame.get('intent') != 'CREATE_EVENT':
            return frame
        return with_crf_entities(text, dict(status=frame['status'], intent=frame['intent'], entities=[]),
                                 raw, tags(), profile=SHORT_TITLES)
    return dict(models, creation=(directory, predict))


def candidate_models(root):
    report = read(ROOT / "docs/ml/EVIDENCIA-SISTEMA-HORA.json")
    check(report["components"], components())
    for key in ("activated", "promoted", "test_evaluated", "holdout_evaluated"):
        check(report[key], False)
    raw = verified_decoder(report, root)
    return {name: load_predictor(*model_files(root, name, spec), int8=True,
                                 _clock_creation_raw=raw if name == "creation" else None)
            for name, spec in components().items()}


def run(payload, root):
    rejection = validate_payload(payload)
    if rejection is not None:
        return rejection
    models = candidate_models(root)
    return interpret_with(payload["text"], models, refined(models))


if __name__ == "__main__":
    try:
        from .owner_approval import local_directory
        result = run(json.load(sys.stdin), local_directory())
    except (KeyError, TypeError, ValueError, RuntimeError, OSError, ImportError):
        result = {"status": "unavailable", "questions": ["La interpretación local no está disponible."]}
    print(json.dumps(result, ensure_ascii=False, allow_nan=False))
