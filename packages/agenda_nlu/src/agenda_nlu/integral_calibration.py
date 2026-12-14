"""Development-only calibration diagnostics for the pinned integral classifiers."""
from collections import Counter
import platform
import subprocess
from pathlib import Path

import torch

from .auto_pipeline import check, save
from .curation import encode
from .family_calibration import metrics
from .integral_evaluation import ARTIFACTS, DOCS, development
from .integral_turn import components, interpret, model_files, predictors, strategy
from .pilot import digest
from .scope_policy import rejects_request
from .scope_comparison import compare_ranking
from .semantic_catalog import load_catalog
from .subword_intents import SubwordIntentModel, TEMPERATURES
from .subword_turn import load_predictor

# Synthetic, exploratory requests only; neither a representative OOD sample nor a threshold.
OOD = (
    "Compra una pizza para cenar", "Envía un correo electrónico a Pedro",
    "Reserva un vuelo a Mérida", "Enciende la luz", "Ejecuta una consulta SQL",
    "¿Cuánto mide la luna?", "Explícame la fotosíntesis", "¿Qué color tiene el cielo?",
    "Necesito una receta de sopa", "Cuéntame sobre los volcanes",
)


def segments(logits, labels, rows, names, temperature):
    catalog = load_catalog()["intents"]
    tables = {"intent": {}, "operation_kind": {}, "risk_proxy": {}}
    # Descriptive proxy only, not an approved product risk taxonomy.
    proxy = {"mutation": "mutation_or_approval", "approval": "mutation_or_approval",
             "query": "query", "dialogue": "dialogue", "unsupported": "unsupported"}
    for dimension in tables:
        keys = [r["intent"] if dimension == "intent" else
                catalog[r["intent"]]["kind"] if dimension == "operation_kind" else
                proxy[catalog[r["intent"]]["kind"]] for r in rows]
        for key in sorted(set(keys)):
            indexes = [i for i, value in enumerate(keys) if value == key]
            tables[dimension][key] = metrics(logits[indexes], labels[indexes], temperature)
    return tables


def compare_unknowns(model, rows):
    """Rank synthetic unknowns against familiar validation phrases without fitting."""
    if not rows or any(r["split"] != "validation" for r in rows):
        raise ValueError("Expected validation controls")
    from .frame_probes import _key
    if {_key(r["text"]) for r in rows} & {_key(t) for t in OOD}:
        raise ValueError("Overlapping OOD diagnostic")
    texts = [r["text"] for r in rows] + list(OOD)
    labels = [r["intent"] for r in rows] + ["OUT_OF_SCOPE"] * len(OOD)
    with torch.inference_mode():
        logits = model.logits(texts).double()
    if logits.shape != (len(labels), len(model.names)) or not torch.isfinite(logits).all():
        raise ValueError("Invalid diagnostic logits")
    probabilities = logits.softmax(1)
    entropy = -(probabilities * logits.log_softmax(1)).sum(1) / torch.log(logits.new_tensor(len(model.names)))
    records = []
    for truth, scores, uncertainty in zip(labels, probabilities, entropy, strict=True):
        confidence, index = scores.max(0)
        guessed = model.names[int(index)]
        records.append(dict(refusal=truth == "OUT_OF_SCOPE", correct=truth == guessed,
                            unknown_probability=float(scores[model.names.index("OUT_OF_SCOPE")]),
                            entropy=float(uncertainty.clamp(0., 1.)),
                            class_and_confidence=float((1 + confidence if guessed == "OUT_OF_SCOPE"
                                                        else 1 - confidence) / 2)))
    return dict(external=sum(r["refusal"] for r in records), total=len(records), threshold=None,
                rankings={key: compare_ranking(records, key)
                          for key in ("unknown_probability", "entropy", "class_and_confidence")})


def evaluate_model(model, rows):
    if not rows or any(row["split"] != "validation" for row in rows):
        raise ValueError("Only validation rows are permitted")
    labels = torch.tensor([model.names.index(row["intent"]) for row in rows])
    with torch.inference_mode():
        raw = model.logits([row["text"] for row in rows]) * model.temperature
    trials = [metrics(raw, labels, t) for t in TEMPERATURES]
    best = min(trials, key=lambda x: (x["nll"], x["temperature"]))
    return {"raw": metrics(raw, labels, 1.0),
            "historical": metrics(raw, labels, model.temperature),
            "validation_grid": trials, "validation_grid_minimum": best["temperature"],
            "segments_historical": segments(raw, labels, rows, model.names, model.temperature)}


def run():
    development_rows, rows = development()
    specs = components()
    results, models = {}, {}
    for name, spec in specs.items():
        folder, evidence = model_files(ARTIFACTS, name, spec)
        check(evidence["validation_sha256"], digest(encode(rows)))
        directory, _ = load_predictor(folder, evidence, int8=False)  # verifies artifact hashes
        model = SubwordIntentModel.load(directory)
        check(model.temperature, evidence["training"]["temperature"])
        results[name] = {"directory": spec["directory"], "input_sha256": spec["input_sha256"],
                         "validation_sha256": spec["validation_sha256"],
                         "historical_temperature_verified": True, **evaluate_model(model, rows),
                         "exploratory_ood": compare_unknowns(model, rows)}
        models[name] = model
    frame_models = predictors(ARTIFACTS, int8=False)
    frame_strategies = {
        "combined_models": strategy(frame_models, literal=False),
        "guarded_hybrid": strategy(frame_models, literal=True),
    }
    outcomes = []
    for text in OOD:
        entry = {"text": text, "explicit_rule_rejection": rejects_request(text), "classifiers": {}}
        for name, model in models.items():
            with torch.inference_mode():
                probabilities = model.logits([text])[0].softmax(0)
            top = probabilities.topk(2)
            entry["classifiers"][name] = {"intent": model.names[int(top.indices[0])],
                "confidence": float(top.values[0]), "margin": float(top.values[0] - top.values[1]),
                "out_of_scope": model.names[int(top.indices[0])] == "OUT_OF_SCOPE"}
        for name, (directory, predict) in frame_strategies.items():
            frame = predict(directory, text)
            entry[name] = {
                "intent": frame.get("intent"),
                "status": frame.get("status"),
                "provenance": frame.get("rule", frame.get("entity_source", "model_or_other")),
            }
        entry["interpreter_status"] = interpret(text, frame_models)["status"]
        entry["interpreter_rejected"] = entry["interpreter_status"] == "unsupported"
        outcomes.append(entry)
    source = Path(__file__)
    return {"scope": "Adaptive weak-label development diagnostics; no activation or threshold. The same validation was used historically to select models and temperatures; estimates are optimistic and are not independent quality evidence.",
            "command": "python -m agenda_nlu.integral_calibration",
            "git_head": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=source.parent, text=True).strip(),
            "calibration_source_sha256": digest(source.read_text(encoding="utf-8").encode()),
            "validation_sha256": digest(encode(rows)), "validation_rows": len(rows),
            "risk_proxy_definition": "Candidate operation kind; mutation and approval grouped as a descriptive proxy, not an approved risk taxonomy.",
            "confidence_definition": "Classifier softmax only; no calibrated hybrid or rule confidence is asserted.",
            "metrics_definition": "Multiclass Brier sums squared errors across classes; ECE uses ten equal-width top-confidence bins.",
            "components": results, "ood": {"source": "handwritten synthetic exploratory requests", "rows": len(OOD),
            "ranking_scope": "Validation plus exploratory requests. Class posterior, normalized entropy and rejection-first confidence. No fitting or threshold. Synthetic examples may resemble training.",
            "exact_training_matches_in_secondary": sum(t in {r["text"] for r in development_rows
                                                            if r["split"] == "train"} for t in OOD),
            "combined_models_definition": "Primary and creation specialist with the scope filter and literal rules disabled for measurement.",
            "guarded_hybrid_definition": "Runtime frame strategy with the scope filter and literal rules enabled.",
            "interpreter_rejections_definition": "Integral interpreter responses with status unsupported.",
            "explicit_rule_rejections": sum(x["explicit_rule_rejection"] for x in outcomes),
            "combined_models_intents": dict(Counter(x["combined_models"]["intent"] for x in outcomes)),
            "guarded_hybrid_intents": dict(Counter(x["guarded_hybrid"]["intent"] for x in outcomes)),
            "interpreter_rejections": sum(x["interpreter_rejected"] for x in outcomes),
            "cases": outcomes},
            "environment": {"python": platform.python_version(), "torch": torch.__version__},
            "test_evaluated": False, "holdout_evaluated": False, "activated": False}


if __name__ == "__main__":
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    save(DOCS / "EVIDENCIA-CALIBRACION-INTEGRAL.json", run())
