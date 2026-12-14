"""Compare an unassisted lexical cycle and a conservative specialist in development."""
from collections import Counter
from functools import partial

import torch

from .auto_pipeline import check, save
from .colloquial_evaluation import component, measure
from .context_entities import PROFILE
from .frame_cycle import DOCS, ROOT, checked_cycle
from .frame_probes import probes
from .frame_quantization import optimize
from .frame_specialist import paired
from .lexical_cycle import inputs
from .subword_turn import load_predictor

# Only consider complete frames for the kinds of phrases added in this cycle.
REQUIRED = {"CREATE_EVENT": {"EVENT_TITLE", "DATE"},
            "RESCHEDULE_EVENT": {"EVENT_REFERENCE", "DATE"},
            "UPDATE_EVENT": {"EVENT_REFERENCE", "LOCATION"},
            "PROVIDE_INFORMATION": {"TIME"}}


def specialize(primary, secondary):
    """Require intent agreement, never mix spans or override a refusal."""
    directory, original = primary
    other, expert = secondary

    def predict(selected, text):
        before = original(selected, text)
        intent = before["intent"]
        if (intent not in REQUIRED or before.get("status") != "experimental_candidate"
                or before.get("entity_source") != "crf"):
            return before
        after = expert(other, text)
        if after["intent"] == "OUT_OF_SCOPE":
            return after
        if (after["intent"] != intent or after.get("status") != "experimental_candidate"
                or after.get("entity_source") != "crf"):
            return before
        old = Counter(e["label"] for e in before["entities"])
        new = Counter(e["label"] for e in after["entities"])
        if (not REQUIRED[intent].issubset(new) or not old <= new or
                any(new[label] != 1 for label in REQUIRED[intent])):
            return before
        if intent == "PROVIDE_INFORMATION" and sum(new.values()) != 1:
            return before
        return after
    return directory, predict


def combined(root, model, *, int8, base, lexical):
    check(model["validation_sha256"], lexical["validation_sha256"])
    return specialize(paired(root, model, int8=int8, creation=base),
                      load_predictor(root, lexical, int8=int8))


def evaluate_cycle(data, combine=combined):
    base, parent, rows, changes, panel, path = data
    cycle = checked_cycle(path, base, rows, changes)
    validation = [r for r in rows if r["split"] == "validation"]
    synthetic = probes(rows)
    mean = cycle["models"]["mean"]
    result = dict(scope="Exploratory development. No registration or activation.",
                  changes=changes, validation_sha256=base["validation_sha256"],
                  dataset_sha256=mean["input_sha256"], training=mean["training"],
                  original_int8=mean["exports"], activated=False, test_evaluated=False,
                  holdout_evaluated=False, results={})
    if mean["exports"]["intent.int8.onnx"]["changed_intents"]:
        mean, result["optimization"] = optimize(ROOT, mean, validation)
        if mean is None:
            result["blocked"] = "INT8 intent disagreement"
            return result
        cycle = dict(cycle, models=dict(cycle["models"], mean=mean))
    lexical = dict(mean, **cycle["profiles"][PROFILE])
    for name, primary, predictor in (
            ("lexical", cycle, load_predictor),
            ("specialist", parent, partial(combine, base=base, lexical=lexical))):
        item = measure(base, primary, validation, synthetic, panel, predictor=predictor)
        item["components"] = dict(primary=component(dict(primary["models"]["mean"],
                                                         **primary["profiles"][PROFILE])))
        if name == "specialist":
            item["components"].update(creation=component(base), secondary=component(lexical))
            # Running with python -m binds the function's module to __main__.
            item["combination"] = combine.__globals__["__spec__"].name + "." + combine.__name__
        result["results"][name] = item
        print(name, [item[k]["metrics"] for k in ("validation", "synthetic", "colloquial")],
              item["civil_short"]["raw"], item["int8_frame_changes"], item["extra_turns"], flush=True)
    return result


if __name__ == "__main__":
    torch.set_num_threads(1)
    save(DOCS / "EVIDENCIA-LEXICO-COLOQUIAL.json", evaluate_cycle(inputs()))
