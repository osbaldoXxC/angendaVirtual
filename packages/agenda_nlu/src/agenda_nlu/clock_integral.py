"""Evaluate a development challenger with a guarded literal clock correction. No fit or activation."""
import torch

from .auto_pipeline import check, read, save
from .clock_turn import refined, replace_creation, verified_decoder
from .clock_challenger import DIAGNOSTICS, diagnose
from .colloquial_probes import BATCHES
from .curation import encode
from .frame_dialogue import _matches
from .integral_evaluation import ARTIFACTS, DOCS, choose, outcomes, panels, signature
from .integral_turn import components, interpret, interpret_with, predictors
from .literal_bio import VERSION
from .pilot import digest


def assess_turns(models, pair, items):
    def turn(text):
        return interpret_with(text, models, pair)

    batches = {name: _matches(turn(text), status, intents) for name, text, status, intents in BATCHES}
    civil = {}
    for key in ("civil_short", "civil_quoted"):
        rows = items[key]
        civil[key] = [i for i, row in enumerate(rows) if turn(row["text"]) !=
                      dict(status="candidate", candidate=dict(intent="CREATE_EVENT", entities=row["entities"]))]
    return dict(batches=batches, failed_civil_indices=civil,
                clock_turn_status=[turn(text)["status"] for text, _ in DIAGNOSTICS])


def run():
    control = read(DOCS / "EVIDENCIA-INTEGRAL-V2.json")
    prior = read(DOCS / "EVIDENCIA-SISTEMA-HORA.json")
    items = panels()
    for report in (control, prior):
        check(report["components"], components())
        check(report["panels_sha256"], digest(encode([items])))
        for field in ("activated", "test_evaluated", "holdout_evaluated"):
            check(report[field], False)
    check(control["rule_version"], VERSION)
    check(prior["diagnostics"]["diagnostic_sha256"], digest(encode([DIAGNOSTICS])))
    raw = verified_decoder(prior, ARTIFACTS)
    fp = replace_creation(predictors(ARTIFACTS, int8=False), raw)
    original = predictors(ARTIFACTS)
    quantized = replace_creation(original, raw)
    left, right = refined(fp), refined(quantized)
    results = outcomes(items, left, right)
    decision = choose(control["results"]["hybrid"], results)
    versus_previous = choose(prior["results"], results)
    incumbent_batches = {name: _matches(interpret(text, original), status, intents)
                         for name, text, status, intents in BATCHES}
    turns = assess_turns(quantized, right, items)
    clocks = diagnose(right)
    clock_parity = all(signature(left[1](left[0], text)) == signature(right[1](right[0], text))
                       for text, _ in DIAGNOSTICS)
    eligible = (decision["preferred"] == "hybrid" and not versus_previous["regressions"]
                and all(turns["batches"].values()) and not any(turns["failed_civil_indices"].values())
                and all(item["exact_time"] for item in clocks) and clock_parity
                and all(status == "clarification_required" for status in turns["clock_turn_status"]))
    return dict(scope="Adaptive development only. Clock probes are synthetic and have incomplete creation fields.",
                rule="literal_clock_boundary_v1", components=components(), replacement=prior["decoder"],
                panels_sha256=prior["panels_sha256"], results=results,
                versus_v2=decision, versus_corrected_decoder=versus_previous, v2_batches_now=incumbent_batches,
                turns=turns, clocks=clocks, clock_parity=clock_parity, diagnostic_sha256=prior["diagnostics"]["diagnostic_sha256"],
                preferred_for_research="corrected_clock" if eligible else "v2",
                historic_control_reproduced=prior["original_control"]["comparable"],
                causal_attribution=False, frozen=False,
                test_evaluated=False, holdout_evaluated=False, activated=False)


if __name__ == "__main__":
    torch.set_num_threads(1)
    result = run()
    save(DOCS / "EVIDENCIA-HORA-INTEGRAL.json", result)
    print(result["preferred_for_research"], result["turns"], result["versus_v2"]["regressions"])
