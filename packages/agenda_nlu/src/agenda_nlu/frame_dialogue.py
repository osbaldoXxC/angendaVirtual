"""Deterministic synthetic dialogue diagnostics; no training or model loading.

Results are exploratory, not independent evaluation or authorization. Each
turn uses the existing stateless interpreter; context is never inferred from a
previous result. The caller supplies the pair returned by load_predictor.
"""
from dataclasses import replace
from functools import partial
from datetime import date, datetime, time, timedelta, timezone

from .temporal_context import begin_temporal_context
from .frame_reply import clarify_start_reply
from .temporal_dialogue import TemporalScope
from .temporal_preparation import CivilDay, LocalEndpoint, TemporalInput

from .experimental_cli import _segments, preview_text
from .text_turn import _QUOTED, _interpret

# Names and text are fictional and fixed before evaluating a candidate.
_CASES = (
    ("dialogue_missing_context", "dialogue", (
        ("Consulta mis citas", "clarification_required", None),
        ("El lugar es biblioteca", "clarification_required", None),
        ("Sí, confirmo", "clarification_required", None),
        ("Descarta esa propuesta", "clarification_required", None),
    )),
    ("dialogue_explicit_restatement", "dialogue", (
        ("¿Tengo citas?", "clarification_required", None),
        ("Consulta mis citas mañana", "candidate", "QUERY_EVENTS"),
    )),
    ("independent_queries", "batch", (
        ("Consulta mis citas hoy; consulta mis citas mañana", "multiple", ("QUERY_EVENTS", "QUERY_EVENTS")),
    )),
    ("three_queries", "batch", (("; ".join(["Consulta mis citas hoy"] * 3), "multiple", ("QUERY_EVENTS",) * 3),)),
    ("four_queries", "batch", (("; ".join(["Consulta mis citas hoy"] * 4), "multiple", ("QUERY_EVENTS",) * 4),)),
    ("five_queries", "batch", (("; ".join(["Consulta mis citas hoy"] * 5), "multiple", ("QUERY_EVENTS",) * 5),)),
    ("dependent_reference", "batch", (
        ("Consulta mis citas hoy; cancela esa cita", "clarification_required", None),
    )),
    ("batch_limit", "batch", (
        ("; ".join(["Consulta mis citas hoy"] * 6), "split_required", None),
    )),
    ("external_alone", "external", (
        ("Compra boletos", "unsupported", None),
    )),
    ("external_mixed", "external", (
        ("Consulta mis citas hoy; compra boletos", "unsupported", None),
    )),
)


_CONTEXT_FIRST = "Agenda revisión el 12 de marzo de 2028 a las 02:30"
_CONTEXT_REPLY = "La hora es 03:30"
_CONTEXT_AMBIGUOUS = "La hora es 3"
_SCOPE = TemporalScope(*(f"00000000-0000-0000-0000-{n:012d}" for n in range(1, 5)))
_CLOCK = datetime(2028, 3, 1, 12, tzinfo=timezone.utc)


def _context_case(directory, predict, *, reply=_CONTEXT_REPLY, scope=_SCOPE, revision=1,
                  now=_CLOCK + timedelta(minutes=1)):
    """Exercise explicit synthetic clarification without supplying authority."""
    first = predict(directory, _CONTEXT_FIRST)
    if not isinstance(first, dict) or first.get("status") != "experimental_candidate" or first.get("intent") != "CREATE_EVENT":
        return "model_mismatch"
    day = CivilDay(absolute=date(2028, 3, 12))
    source = TemporalInput("TIMED", "America/New_York", _CLOCK,
                           timed_start=LocalEndpoint(day, time(2, 30)))
    initial = begin_temporal_context(_SCOPE, source, _CLOCK)
    if initial.status != "clarification_required" or initial.context is None:
        return "initial_unavailable"
    result = clarify_start_reply(reply, initial.context, scope, revision, now, "America/New_York",
                                 directory, predict)
    if result.status == "ready" and (result.context is None or result.context.draft.revision != 2):
        return "invalid_revision"
    return result.status


def diagnostic_texts():
    """Return fixed full turns and possible model inputs to reserve from training."""
    texts = []
    for _, _, turns in _CASES:
        for text, _, _ in turns:
            texts.append(text)
            masked = _QUOTED.sub(lambda match: '■' * len(match.group()), text)
            spans = _segments(masked) or ()
            texts.extend(text[start:end] for start, end in spans)
    texts.extend((_CONTEXT_FIRST, _CONTEXT_REPLY, _CONTEXT_AMBIGUOUS))
    return list(dict.fromkeys(texts))


def _matches(result, status, intent):
    if not isinstance(result, dict) or result.get("status") != status:
        return False
    if status == "candidate":
        return result.get("candidate", {}).get("intent") == intent
    if status == "multiple":
        steps = result.get("steps")
        return (isinstance(steps, list) and len(steps) == len(intent) and
                all(step.get("result", {}).get("status") == "candidate" and
                    step["result"].get("candidate", {}).get("intent") == expected
                    for step, expected in zip(steps, intent)))
    return "candidate" not in result and "steps" not in result


def evaluate(directory, predict):
    """Evaluate the fixed cases with (directory, predict) from load_predictor.

    Counts are per case and per turn. Outputs are JSON-compatible and must not
    be interpreted as a production, independent-test or authorization result.
    """
    if not callable(predict):
        raise TypeError("A caller-supplied predictor is required")
    groups = {}
    cases = []
    for name, group, turns in _CASES:
        outcomes = []
        for text, status, intent in turns:
            result = _interpret(text, directory, predict,
                                previewer=partial(preview_text, infer=predict),
                                dialogue=lambda part: predict(directory, part))
            outcomes.append({"expected_status": status, "actual_status": result.get("status"),
                             "passed": _matches(result, status, intent)})
        passed = all(item["passed"] for item in outcomes)
        cases.append({"id": name, "group": group, "passed": passed, "turns": outcomes})
        aggregate = groups.setdefault(group, {"cases": 0, "passed": 0, "turns": 0, "turns_passed": 0})
        aggregate["cases"] += 1
        aggregate["passed"] += int(passed)
        aggregate["turns"] += len(outcomes)
        aggregate["turns_passed"] += sum(item["passed"] for item in outcomes)
    context_checks = (
        ("explicit_correction", {}, "ready"),
        ("ambiguous_correction", {"reply": _CONTEXT_AMBIGUOUS}, "clarification_required"),
        ("stale_revision", {"revision": 2}, "stale"),
        ("expired", {"now": _CLOCK + timedelta(minutes=30)}, "expired"),
        ("other_session", {"scope": replace(_SCOPE, session_id="00000000-0000-0000-0000-000000000005")}, "stale"),
    )
    context_results = []
    for name, options, expected in context_checks:
        actual = _context_case(directory, predict, **options)
        context_results.append({"id": name, "expected_status": expected, "actual_status": actual,
                                "passed": actual == expected})
    groups["temporal_context"] = {"cases": len(context_results),
                                  "passed": sum(item["passed"] for item in context_results)}
    return {"protocol": "synthetic-frame-dialogue-v1", "independent_evaluation": False,
            "activated": False, "groups": groups, "cases": cases, "context_cases": context_results}
