"""Development-only comparison retaining the PR 60 creation extractor."""
from functools import partial

from .auto_pipeline import check, save
from .context_entities import PROFILE
from .context_training import DOCS
from .frame_cycle import ROOT, SOURCE, inputs, checked_cycle, stages
from .frame_evaluation import compare
from .frame_probes import probes
from .specialist_cache import require_development
from .subword_turn import load_predictor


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


def paired(root, model, *, int8, creation):
    require_development(creation)
    check(model["validation_sha256"], creation["validation_sha256"])
    return combine(load_predictor(root, model, int8=int8),
                   load_predictor(SOURCE, creation, int8=int8))


def report():
    base, rows, guards = inputs()
    validation = [r for r in rows if r["split"] == "validation"]
    datasets = list(stages(rows, guards))
    synthetic = probes(datasets[-1][1])
    scores = {}
    # Compare both heads of each cycle containing the explicit time responses.
    for name, data, changes in datasets:
        if name not in ("refined", "scope", "availability"):
            continue
        cycle = checked_cycle(ROOT / (name + ".json"), base, data, changes)
        for head, model in cycle["models"].items():
            entry = dict(model, **cycle["profiles"][PROFILE])
            label = name + "/" + head
            if model["exports"]["intent.int8.onnx"]["changed_intents"]:
                scores[label] = {"blocked": "INT8 disagreement"}
                continue
            result = compare(ROOT, entry, validation, synthetic, predictor=partial(paired, creation=base))
            scores[label] = dict(result, input_sha256=entry["input_sha256"])
            print(label, result["validation"]["metrics"], result["synthetic"]["metrics"],
                  result["civil_short"]["raw"]["exact_frames"], result["external"], flush=True)
    return dict(scope="Adaptive development comparisons. Never activate from this report.",
                creation_classifier=base["directory"], creation_crf_sha256=base["crf_sha256"],
                validation_sha256=base["validation_sha256"], results=scores,
                test_evaluated=False, holdout_evaluated=False, activated=False)


if __name__ == "__main__":
    import torch
    torch.set_num_threads(1)
    save(DOCS / "EVIDENCIA-MARCOS-ESPECIALISTA.json", report())
