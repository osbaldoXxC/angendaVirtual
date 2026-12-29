"""Opt-in local candidate for text or a user-reviewed transcript. No commands run."""
from functools import partial
import json
from pathlib import Path
import sys

from .auto_pipeline import check, read
from .civil_candidate import verify_short_civil
from .context_entities import PROFILE, SHORT_TITLES
from .experimental_cli import preview_text
from .literal_bio import hybrid
from .pilot import digest
from .scope_policy import REFUSAL, rejects_request
from .specialist_cache import require_development
from .subword_turn import load_predictor
from .text_turn import _interpret

ROOT = Path(__file__).resolve().parents[4]
COMPONENTS_SHA = "faa6a46d215f12af7a1f96855b76a3575c18ca1476ba2e7d7c94743075f78e38"


def components():
    report = read(ROOT / "docs/ml/EVIDENCIA-TITULOS-COLOQUIAL.json")
    require_development(report)
    items = report["results"]["specialist"]["components"]
    check(digest(json.dumps(items, sort_keys=True).encode()), COMPONENTS_SHA)
    return items


def model_files(root, name, spec):
    folder = root / ("weak" if name == "creation" else "frame-cycles")
    directory = folder / spec["directory"]
    if (folder.resolve().parent != root.resolve() or directory.resolve().parent != folder.resolve()
            or (directory / "report.json").resolve().parent != directory.resolve()):
        raise ValueError("Unexpected development path")
    model = read(directory / "report.json")
    require_development(model)
    body = {k: v for k, v in model.items() if k != "directory"}
    check("subword-"+digest(json.dumps(body, sort_keys=True).encode())[:16], spec["directory"])
    for key in ("directory", "input_sha256", "validation_sha256", "artifacts"):
        check(model[key], spec[key])
    return folder, dict(model, **spec, crf_profile=SHORT_TITLES if name == "creation" else PROFILE)


def predictors(root, *, int8=True):
    return {key: load_predictor(*model_files(root, key, spec), int8=int8)
            for key, spec in components().items()}


def combine(primary, creation):
    """Require agreement before accepting a whole creation frame. Never splice fields."""
    directory, general = primary
    folder, specialist = creation

    def predict(selected, text):
        value = general(selected, text)
        if value["intent"] != "CREATE_EVENT":
            return value
        other = specialist(folder, text)
        if other["intent"] == "OUT_OF_SCOPE":
            return other
        if other["intent"] != "CREATE_EVENT" or other.get("entity_source") != "crf":
            return dict(status="unavailable", intent="CREATE_EVENT", entities=[])
        return other
    return directory, predict


def strategy(models, *, literal):
    primary = combine(models["primary"], models["creation"])
    return hybrid(primary, replies=models["secondary"]) if literal else primary


def interpret(text, models):
    return interpret_with(text, models, strategy(models, literal=True))


def interpret_with(text, models, predictor):
    """Exercise the same turn preparation with an explicit development strategy."""
    directory, predict = predictor
    def reader(name):
        folder, infer = models[name]
        return partial(infer, folder)
    verify = partial(verify_short_civil, dates=reader("primary"), short=reader("creation"), reconcile_range=True)
    return _interpret(text, directory, predict, previewer=partial(preview_text, infer=predict),
                      dialogue=partial(predict, directory), verify_dates=verify)


def validate_payload(payload):
    if (type(payload) is not dict or set(payload) != {"text"} or type(payload["text"]) is not str
            or not payload["text"].strip() or len(payload["text"]) > 512
            or "\n" in payload["text"] or "\r" in payload["text"]):
        return {"status": "clarification_required", "questions": ["Indica una instrucción de agenda."]}
    if rejects_request(payload["text"]):
        return {"status": "unsupported", "questions": [REFUSAL]}
    return None


def run(payload, root):
    rejection = validate_payload(payload)
    if rejection is not None:
        return rejection
    return interpret(payload["text"], predictors(root))


if __name__ == "__main__":
    try:
        from .owner_approval import local_directory
        result = run(json.load(sys.stdin), local_directory())
    except (KeyError, TypeError, ValueError, RuntimeError, OSError, ImportError):
        result = {"status": "unavailable", "questions": ["La interpretación local no está disponible."]}
    print(json.dumps(result, ensure_ascii=False, allow_nan=False))
