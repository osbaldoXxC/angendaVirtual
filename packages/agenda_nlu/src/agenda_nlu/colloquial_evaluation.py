"""Paired development diagnostics. A model frame cannot authorize a turn."""
from functools import partial

import torch

from . import colloquial_probes as panel
from .auto_pipeline import save
from .colloquial_cycle import candidate_path, datasets
from .context_entities import PROFILE
from .context_experiment import evaluate
from .curation import encode
from .experimental_cli import preview_text
from .frame_cycle import DOCS, ROOT, checked_cycle
from .frame_dialogue import _context_case, _matches
from .frame_evaluation import compare, details
from .frame_probes import _key, probes
from .frame_specialist import paired
from .pilot import digest
from .text_turn import _interpret

REPLIES = ("Mejor a las 17:40", "A las 08:52, porfa", "A las 16:37, por favor.")
TURNS = tuple("Consulta mis citas hoy y " + c + " consulta mis citas mañana"
              for c in ("luego", "después", "también"))
EXTERNAL = ("Enciende las luces de la casa.", "Apaga el ventilador", "Prende el televisor")


def component(model):
    """Bind each member of a composite predictor to its own weights and data."""
    return {key: model[key] for key in ("directory", "input_sha256", "artifacts",
            "crf_directory", "crf_sha256", "crf_input_sha256", "validation_sha256")}


def turns(directory, predict):
    def interpret(text):
        return _interpret(text, directory, predict, previewer=partial(preview_text, infer=predict),
                          dialogue=lambda part: predict(directory, part))
    return dict(context=[_context_case(directory, predict, reply=t) for t in REPLIES],
                connectors=[_matches(interpret(t), "multiple", ("QUERY_EVENTS",)*2) for t in TURNS],
                external=[_matches(interpret(prefix + t), "unsupported", None)
                          for t in EXTERNAL for prefix in ("", "Consulta mis citas hoy y luego ")])


def measure(base, cycle, validation, synthetic, cases, *, predictor=None):
    model = dict(cycle["models"]["mean"], **cycle["profiles"][PROFILE])
    if predictor is None:
        predictor = partial(paired, creation=base)
    result = compare(ROOT, model, validation, synthetic, predictor=predictor)
    directory, predict = predictor(ROOT, model, int8=True)
    fp_dir, fp = predictor(ROOT, model, int8=False)
    def infer(t):
        return predict(directory, t)
    _, metrics = evaluate(cases, infer)
    metrics.update(details(cases, [infer(r["text"]) for r in cases]))
    turns_report = panel.evaluate(directory, predict)
    result.update(colloquial=metrics, batches=turns_report["batches"], context=turns_report["context"],
                  extra_turns=turns(directory, predict), int8=model["exports"]["intent.int8.onnx"],
                  input_sha256=model["input_sha256"], artifacts=model["artifacts"])
    def changed(text):
        a, b = infer(text), fp(fp_dir, text)
        return any(a.get(k) != b.get(k) for k in ("intent", "entities", "entity_source", "status"))
    result["int8_frame_changes"]["colloquial"] = sum(changed(t) for t in panel.texts()+list(REPLIES+TURNS))
    return result


def report():
    base, parent, rows, delta, cases = datasets()
    current = checked_cycle(candidate_path(rows), base, rows, delta)
    guarded = {_key(r["text"]) for r in rows}
    if guarded & {_key(t) for t in REPLIES+TURNS+EXTERNAL}:
        raise ValueError("Additional diagnostic overlaps development data")
    validation = [r for r in rows if r["split"] == "validation"]
    synthetic = probes(rows)
    results = {}
    for name, cycle in (("parent", parent), ("expanded", current)):
        result = measure(base, cycle, validation, synthetic, cases)
        result["components"] = dict(primary=component(dict(cycle["models"]["mean"],
                                              **cycle["profiles"][PROFILE])), creation=component(base))
        results[name] = result
        print(name, [result[k]["metrics"] for k in ("validation", "synthetic", "colloquial")],
              result["extra_turns"], result["int8_frame_changes"], flush=True)
    return dict(scope="Weak validation, synthetic development only. Same turn policy in both arms.",
                changes=delta, validation_sha256=base["validation_sha256"],
                training=current["models"]["mean"]["training"],
                creation=base["directory"], extra_sha256=digest(encode(REPLIES+TURNS+EXTERNAL)),
                results=results, test_evaluated=False, holdout_evaluated=False, activated=False)


if __name__ == "__main__":
    torch.set_num_threads(1)
    save(DOCS / "EVIDENCIA-COLOQUIAL.json", report())
