"""Server-selected local development adapter for the PyTorch TF-IDF and CRF pair."""
from functools import partial
from pathlib import Path
import re

from .auto_pipeline import read, check
from .experimental_cli import preview_text
from .fit_policy import valid_entities, valid_recurrent
from .pilot import digest
from .semantic_catalog import load_catalog
from .text_turn import _interpret, main


def load_predictor(root, evidence, *, int8=False, _clock_creation_raw=None):
    from .crf_inference import with_crf_entities

    if not re.fullmatch(r"subword-[0-9a-f]{16}", evidence["directory"]):
        raise ValueError("Invalid classifier version")
    if not re.fullmatch(r"[0-9a-f]{64}", evidence["input_sha256"]):
        raise ValueError("Invalid development version")
    if not re.fullmatch(r"[0-9a-f]{64}", evidence["crf_input_sha256"]):
        raise ValueError("Invalid entity training version")
    profile = evidence.get("crf_profile")
    if profile is not None:
        from .context_entities import PROFILES
        if profile not in PROFILES:
            raise ValueError("Invalid feature profile")
        check(evidence["crf_input_sha256"],evidence["input_sha256"])
        expected = "context-"+evidence["input_sha256"][:16]+"-"+profile
        if not re.fullmatch(re.escape(expected)+r"(?:-oof-[0-9a-f]{16})?",evidence["crf_directory"]):
            raise ValueError("Invalid contextual entity version")
    elif evidence["crf_directory"].startswith("entities-"):
        check(evidence["crf_input_sha256"], evidence["input_sha256"])
        check(valid_entities(evidence["crf_directory"],evidence["input_sha256"]),True)
    else:
        check(valid_recurrent(evidence["crf_directory"],evidence["crf_input_sha256"]),True)
    directory = root / evidence["directory"]
    entities = root / evidence["crf_directory"]
    if any(path.resolve().parent != root.resolve() for path in (directory, entities)):
        raise ValueError("Invalid artifact location")
    def verified(name):
        path = directory / name
        if path.resolve().parent != directory.resolve():
            raise ValueError("Unexpected model file location")
        content = path.read_bytes()
        check(digest(content), evidence["artifacts"][name])
        return content

    metadata, arrays = verified("subwords.json"), verified("subwords.npz")
    entity_path = entities / "entities.crfsuite"
    if entity_path.resolve().parent!=entities.resolve():
        raise ValueError("Invalid CRF location")
    raw = entity_path.read_bytes()
    check(digest(raw), evidence["crf_sha256"])
    if _clock_creation_raw is not None:
        from .clock_turn import CRF_SHA
        from .integral_turn import components
        from .context_entities import SHORT_TITLES
        if not int8 or not isinstance(_clock_creation_raw, bytes) or profile != SHORT_TITLES:
            raise ValueError("Invalid clock creation decoder")
        check(digest(_clock_creation_raw), CRF_SHA)
        for key, value in components()["creation"].items():
            check(evidence[key], value)
    tags = {"O": 0}
    for label in sorted(load_catalog()["entities"]):
        for prefix in ("B-", "I-"):
            tags[prefix + label] = len(tags)
    if int8:
        from .compact_intents import quantized_classifier
        check(evidence["exports"]["intent.int8.onnx"]["changed_intents"], 0)
        classify = quantized_classifier(metadata, arrays, verified("intent.int8.onnx"))
    else:
        import torch
        from .subword_intents import SubwordIntentModel
        model = SubwordIntentModel.load(directory)

        def classify(text):
            with torch.inference_mode():
                probabilities = model.logits([text])[0].softmax(dim=0)
            return model.names[int(probabilities.argmax())], float(probabilities.max())

    def predict(selected, text):
        check(selected, directory)
        intent, confidence = classify(text)
        result = {"status": "experimental_candidate", "intent": intent,
                  "confidence": confidence, "entities": []}
        if intent == "OUT_OF_SCOPE":
            return result
        if _clock_creation_raw is not None and intent == "CREATE_EVENT":
            result = dict(status=result["status"], intent=intent, entities=[])
            return with_crf_entities(text, result, _clock_creation_raw, tags, profile=profile)
        return with_crf_entities(text, result, raw, tags, profile=profile)

    return directory, predict


def quoted_evidence(docs):
    parent = read(docs / "EVIDENCIA-AMPLIACION-ENTIDADES.json")["development"]
    report = read(docs / "EVIDENCIA-TITULOS-LITERALES.json")
    model = report["development"]
    check(report["comparison_directory"],parent["directory"])
    check(model["validation_sha256"],parent["validation_sha256"])
    check(model["training"]["configuration"],parent["training"]["configuration"])
    check(model["input_sha256"],model["crf_input_sha256"])
    check(model["validation_count"],model["exports"]["intent.int8.onnx"]["validation_examples"])
    if any(model[key] is not False for key in ("test_evaluated","holdout_evaluated","activated")):
        raise ValueError("Expected a development-only experiment")
    return model


def corrected_evidence(docs):
    parent = read(docs / "EVIDENCIA-INTERVALOS-LITERALES.json")["development"]
    report = read(docs / "EVIDENCIA-ROLES-CITADOS.json")
    check(report["baseline_sha256"],parent["input_sha256"])
    check(report["curation"],"curated-es-v7")
    model = report["development"]
    check(model["validation_sha256"],parent["validation_sha256"])
    check(model["training"]["configuration"],parent["training"]["configuration"])
    check(model["train_count"]+report["changes"]["quarantined"],parent["train_count"])
    check(model["input_sha256"],model["crf_input_sha256"])
    check(model["validation_count"],model["exports"]["intent.int8.onnx"]["validation_examples"])
    if any(model[k] is not False for k in ("test_evaluated","holdout_evaluated","activated")):
        raise ValueError("Expected a development-only experiment")
    return model


def refusal_evidence(docs):
    parent = corrected_evidence(docs)
    report = read(docs / "EVIDENCIA-AMPLIACION-RECHAZO.json")
    model = report["development"]
    check(report["original_input_sha256"],parent["input_sha256"])
    check(model["input_sha256"],model["crf_input_sha256"])
    check(model["crf_sha256"],parent["crf_sha256"])
    check(model["training"]["configuration"],parent["training"]["configuration"])
    check(model["train_count"],parent["train_count"]+report["added"])
    check(model["validation_sha256"],parent["validation_sha256"])
    check(model["validation_count"],parent["validation_count"])
    check(model["exports"]["intent.int8.onnx"]["validation_examples"],model["validation_count"])
    if any(model[k] is not False for k in ("test_evaluated","holdout_evaluated","activated")):
        raise ValueError("Expected a development-only experiment")
    return model


def dialogue_evidence(docs, parent):
    report = read(docs / "EVIDENCIA-DIALOGO-LITERAL.json")
    model = report["development"]
    check(report["annotation_method"],"dialogue-answer-es-v1")
    check(report["baseline_sha256"],parent["input_sha256"])
    check(report["added"],sum(report["families"].values()))
    check(model["train_count"],parent["train_count"]+report["added"])
    check(model["training"]["configuration"],parent["training"]["configuration"])
    check(model["validation_sha256"],parent["validation_sha256"])
    check(model["validation_count"],parent["validation_count"])
    check(model["input_sha256"],model["crf_input_sha256"])
    check(model["exports"]["intent.int8.onnx"]["validation_examples"],model["validation_count"])
    check(model["exports"]["intent.int8.onnx"]["changed_intents"],0)
    if any(model[k] is not False for k in ("test_evaluated","holdout_evaluated","activated")):
        raise ValueError("Expected a development-only dialogue experiment")
    return model


def civil_evidence(docs,parent,*,short_titles=False):
    report = read(docs/("EVIDENCIA-CIVIL-BREVE.json" if short_titles else "EVIDENCIA-LUGARES-CIVILES.json"))
    model = report["development"]
    context = read(docs/("EVIDENCIA-LIMITES-BREVES.json" if short_titles else "EVIDENCIA-LIMITES-LUGARES.json"))
    check(report["baseline_sha256"],parent["input_sha256"])
    methods=["civil-template-es-v1","civil-template-es-v2"]
    if short_titles:
        methods.insert(0,"civil-short-title-es-v1")
        check(report["added"],report["roles"]["EVENT_TITLE"])
        check(context["probes_sha256"],read(docs/"EVIDENCIA-LIMITES-LUGARES.json")["probes_sha256"])
    check(report["methods"],methods)
    check(report["added"],report["roles"]["EVENT_TYPE"])
    check(model["input_sha256"],model["crf_input_sha256"])
    check(model["input_sha256"],context["input_sha256"])
    check(model["train_count"],parent["train_count"]+report["added"])
    check(model["training"]["configuration"],parent["training"]["configuration"])
    check(model["validation_count"],parent["validation_count"])
    check(model["exports"]["intent.int8.onnx"]["validation_examples"],model["validation_count"])
    check(model["exports"]["intent.int8.onnx"]["changed_intents"],0)
    check(context["validation"]["rows"],model["validation_count"])
    for item in (context,model):
        check(item["validation_sha256"],parent["validation_sha256"])
        if any(item[k] is not False for k in ("test_evaluated","holdout_evaluated","activated")):
            raise ValueError("Expected development-only civil models")
    profile = context["profile"]
    check(set(profile),{"crf_directory","crf_profile","crf_sha256"})
    check(profile["crf_profile"],"spanish-short-titles-v1" if short_titles else "spanish-bounds-v1")
    return dict(model,**profile)


def interpret_subwords(text, root, *, family_model=False, int8=False, quoted=False, refusals=False,
                       dialogue=False, civil=False, short_titles=False):
    if short_titles and not civil:
        raise ValueError("Short titles require the experimental civil checks")
    docs = Path(__file__).resolve().parents[4] / "docs/ml"
    if quoted or refusals or dialogue or civil:
        if not int8 or family_model or sum((quoted,refusals,dialogue,civil))!=1:
            raise ValueError("Expected a single explicit INT8 profile")
        evidence = corrected_evidence(docs) if quoted else refusal_evidence(docs)
    elif family_model or int8:
        experiment = read(docs / "EVIDENCIA-VALIDACION-FAMILIAS.json")
        evidence = experiment["development"]
        check(evidence["training"]["configuration"], experiment["selection"]["selected"])
    else:
        evidence = read(docs / "EVIDENCIA-SUBPALABRAS.json")
    directory, infer = load_predictor(root, evidence, int8=int8)
    def lazy_specialist(select):
        specialist = None
        def resolve(part):
            nonlocal specialist
            if specialist is None:
                specialist = load_predictor(root,select(docs,evidence),int8=True)
            location,predict = specialist
            return predict(location,part)
        return resolve
    verify=lazy_specialist(civil_evidence) if civil else None
    if short_titles:
        from .civil_candidate import verify_short_civil
        verify=partial(verify_short_civil,dates=verify,
                       short=lazy_specialist(partial(civil_evidence,short_titles=True)))
    return _interpret(text, directory, infer, previewer=partial(preview_text, infer=infer),
                      dialogue=lazy_specialist(dialogue_evidence) if dialogue or civil else None,
                      verify_dates=verify)


if __name__ == "__main__":
    main(experimental_subwords=True)
