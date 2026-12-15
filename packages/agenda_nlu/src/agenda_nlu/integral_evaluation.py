"""Compare whole development strategies against the pinned incumbent, without fitting."""
from collections import Counter
from functools import partial

import torch

from . import colloquial_probes as colloquial
from .auto_pipeline import check, read, save
from .civil_probe import probes as civil
from .colloquial_evaluation import turns, REPLIES, TURNS, EXTERNAL
from .context_experiment import evaluate
from .curation import encode
from .experimental_cli import preview_text
from .frame_dialogue import diagnostic_texts, evaluate as dialogue
from .frame_evaluation import CASES, details
from .frame_probes import probes
from .integral_turn import ROOT, components, predictors, strategy, interpret
from .literal_bio import VERSION
from .pilot import digest, read_lines
from .text_turn import _interpret

ARTIFACTS = ROOT / "ml/artifacts"
DOCS = ROOT / "docs/ml"
SOURCES = ("crf", VERSION)


def development():
    item = components()["secondary"]
    file = ARTIFACTS / "frame-cycles" / ("development-" + item["input_sha256"][:16] + ".jsonl")
    check(digest(file.read_bytes()), item["input_sha256"])
    rows = list(read_lines(file))
    check({r["split"] for r in rows}, {"train", "validation"})
    validation = [r for r in rows if r["split"] == "validation"]
    check(digest(encode(validation)), item["validation_sha256"])
    check(len(validation), 139)
    return rows, validation


def panels():
    rows, validation = development()
    return {
        "validation": validation,
        "paraphrases": probes(rows),
        "colloquial": colloquial.probes(rows),
        "civil_short": [dict(row, intent="CREATE_EVENT") for row in civil(short=True)],
        "civil_quoted": [dict(row, intent="CREATE_EVENT") for row in civil(short=False)],
    }


def signature(frame):
    return tuple(frame.get(k) for k in ("status", "intent", "entities", "entity_source", "rule"))


def outcomes(items, fp, quantized):
    cached = {}
    def infer(text):
        if text not in cached:
            cached[text] = quantized[1](quantized[0], text)
        return cached[text]
    def changed(text):
        return signature(infer(text)) != signature(fp[1](fp[0], text))
    result = {}
    for name, rows in items.items():
        _, scores = evaluate(rows, infer, sources=SOURCES)
        observed = [infer(r["text"]) for r in rows]
        scores.update(details(rows, observed, sources=SOURCES))
        scores["exact_indices"] = [
            i for i, (row, frame) in enumerate(zip(rows, observed, strict=True))
            if frame["intent"] == row["intent"] and
            (frame["intent"] == "OUT_OF_SCOPE" or frame.get("entity_source") in SOURCES) and
            {(e["label"], e["start"], e["end"]) for e in frame["entities"]} ==
            {(e["label"], e["start"], e["end"]) for e in row["entities"]}
        ]
        check(len(scores["exact_indices"]), scores["metrics"]["exact_frames"])
        scores["provenance"] = Counter(r.get("rule", r.get("entity_source", "other")) for r in observed)
        scores["changed_int8"] = sum(changed(r["text"]) for r in rows)
        check(scores["metrics"]["exact_frames"], sum(v["exact_frames"] for v in scores["by_intent"].values()))
        result[name] = scores
    directory, predict = quantized
    def rejected(t):
        value = _interpret(t, directory, predict, previewer=partial(preview_text, infer=predict))
        return value.get("status") == "unsupported" and not ({"steps", "candidate"} & set(value))
    extra = turns(*quantized)
    diagnostics = colloquial.evaluate(*quantized)
    connected = dialogue(*quantized)
    checks = {k: v["passed"] for k, v in connected["groups"].items()}
    checks.update(colloquial_batches=diagnostics["batches"]["passed"],
                  colloquial_context=diagnostics["context"]["passed"],
                  connectors=sum(extra["connectors"]), extra_rejections=sum(extra["external"]),
                  clock_replies=extra["context"].count("ready"),
                  rejected=sum(rejected(t) for t in CASES),
                  mixed=sum(rejected("Consulta mis citas hoy; " + t) for t in CASES))
    extra_inputs = set([*diagnostic_texts(), *colloquial.texts(), *REPLIES, *TURNS, *EXTERNAL, *CASES])
    return dict(panels=result, checks=checks, extra_int8_changes=sum(map(changed, extra_inputs)),
                batches=diagnostics["batches"], additional=extra)


def choose(before, after):
    """Development preference only. A gain cannot offset any monitored regression."""
    regressions = []
    improvements = []
    paired = {}
    for panel, old in before["panels"].items():
        new = after["panels"][panel]
        check(old["rows"], new["rows"])
        a, b = set(old["exact_indices"]), set(new["exact_indices"])
        paired[panel] = dict(gained=sorted(b-a), lost=sorted(a-b), retained=len(a & b))
        if a - b:
            regressions.append(panel + "/lost_frames")
        if new["changed_int8"]:
            regressions.append(panel + "/int8")
        for metric in ("intent_correct", "exact_entities", "exact_frames", "entity_micro_f1"):
            if new["metrics"][metric] < old["metrics"][metric]:
                regressions.append(panel + "/" + metric)
            if metric == "exact_frames" and new["metrics"][metric] > old["metrics"][metric]:
                improvements.append(panel)
        for kind, previous in old["by_intent"].items():
            current = new["by_intent"][kind]
            for metric in ("wrong_mutation_or_approval", "false_refusal"):
                if current[metric] > previous[metric]:
                    regressions.append("/".join((panel, kind, metric)))
            if current["exact_frames"] < previous["exact_frames"]:
                regressions.append("/".join((panel, kind, "exact_frames")))
    for key, count in before["checks"].items():
        if after["checks"][key] < count:
            regressions.append("turn/" + key)
    if after["extra_int8_changes"]:
        regressions.append("diagnostic_int8")
    return dict(preferred="hybrid" if improvements and not regressions else "incumbent",
                regressions=regressions, paired=paired, improved_panels=improvements, frozen=False)


def run():
    items = panels()
    fp, quantized = (predictors(ARTIFACTS, int8=mode) for mode in (False, True))
    results = {}
    for name in ("incumbent", "hybrid"):
        results[name] = outcomes(items, *(strategy(m, literal=name == "hybrid") for m in (fp, quantized)))
        print(name, {k: v["metrics"] for k, v in results[name]["panels"].items()}, results[name]["checks"], flush=True)
    selection = choose(results["incumbent"], results["hybrid"])
    prior = read(DOCS / "EVIDENCIA-INTEGRAL.json")
    check(prior["rule_version"], "literal-bio-es-v1")
    check(prior["components"], components())
    check(prior["panels_sha256"], digest(encode([items])))
    comparison = choose(prior["results"]["hybrid"], results["hybrid"])
    comparison["preferred"] = VERSION if comparison["preferred"] == "hybrid" else prior["rule_version"]
    checks = {}
    for name, text, status, intent in colloquial.BATCHES:
        from .frame_dialogue import _matches
        checks[name] = _matches(interpret(text, quantized), status, intent)
    civil_turns = {}
    for name in ("civil_short", "civil_quoted"):
        rows = items[name]
        prepared = [interpret(row["text"], quantized) for row in rows]
        exact = sum(result == dict(status="candidate", candidate=dict(
            intent="CREATE_EVENT", entities=row["entities"]))
            for result, row in zip(prepared, rows, strict=True))
        civil_turns[name] = dict(exact=exact, total=len(rows), statuses=Counter(r["status"] for r in prepared))
        if exact != len(rows):
            selection["preferred"] = "incumbent"
            selection["regressions"].append(name + "/incomplete_turn")
        if exact < prior["civil_turns"][name]["exact"]:
            comparison["regressions"].append(name + "/lost_civil_turn")
    for name, passed in prior["integrated_turns"].items():
        if passed and not checks[name]:
            comparison["regressions"].append("integrated/" + name)
    if comparison["regressions"] or selection["preferred"] != "hybrid":
        comparison["preferred"] = prior["rule_version"]
    print(comparison, flush=True)
    return dict(scope="Adaptive development only. No activation, acceptance threshold or blind inference.",
                components=components(), rule_version=VERSION, panels_sha256=digest(encode([items])),
                results=results, selection=selection, integrated_turns=checks, civil_turns=civil_turns,
                versus_previous_hybrid=comparison,
                test_evaluated=False, holdout_evaluated=False, activated=False)


if __name__ == "__main__":
    torch.set_num_threads(1)
    save(DOCS / "EVIDENCIA-INTEGRAL-V2.json", run())
