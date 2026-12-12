"""Descriptive calibration summaries for supplied model scores.

No data is loaded, model run, threshold selected, model approved or mutation
executed here. A trusted experiment host must authenticate de-identified
examples, annotations, model version and split provenance; it must protect the
holdout and choose bin boundaries before examining results.
"""
from dataclasses import dataclass
from math import isfinite, log
from types import MappingProxyType
from typing import Literal, Mapping, Sequence

from .quality_report import EvaluationExample


@dataclass(frozen=True)
class ScoredExample:
    outcome: EvaluationExample
    # Candidate probabilities, not calibrated confidence or an authorization.
    probabilities: Mapping[str, float]


@dataclass(frozen=True)
class CalibrationBin:
    lower: float
    upper: float
    count: int
    mean_confidence: float | None
    accuracy: float | None


@dataclass(frozen=True)
class CalibrationSegment:
    count: int
    top_label_accuracy: float | None
    mean_confidence: float | None
    brier_score: float | None
    log_loss: float | None
    zero_probability_count: int
    bins: tuple[CalibrationBin, ...]


@dataclass(frozen=True)
class CalibrationReport:
    split: Literal["validation", "test", "ood"]
    # Known and OOD are reported separately; OOD has no in-domain label.
    in_domain: CalibrationSegment | None
    out_of_domain: CalibrationSegment | None
    by_operation: Mapping[str, tuple[CalibrationSegment | None, CalibrationSegment | None]]
    by_risk: Mapping[str, tuple[CalibrationSegment | None, CalibrationSegment | None]]


def _finite_number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and isfinite(value)


def _label(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip()) and value == value.strip()


def _segment(rows: Sequence[tuple[EvaluationExample, dict[str, float]]], bounds: tuple[float, ...], known: bool) -> CalibrationSegment | None:
    if not rows:
        return None
    summaries: list[tuple[float, bool]] = []
    brier_total = 0.0
    loss_total = 0.0
    zero_probability_count = 0
    for outcome, scores in rows:
        highest = max(scores.values())
        winners = [label for label, score in scores.items() if score == highest]
        # Ties are not broken by class order and are conservatively counted as incorrect.
        correct = len(winners) == 1 and known and winners[0] == outcome.expected_intent
        summaries.append((highest, correct))
        if known:
            brier_total += sum((probability - (1.0 if label == outcome.expected_intent else 0.0)) ** 2
                               for label, probability in scores.items())
            probability = scores[outcome.expected_intent]  # validated before entering this function
            # Zero probability means unbounded log loss; report its count explicitly.
            if probability > 0:
                loss_total += -log(probability)
            else:
                zero_probability_count += 1
    bins: list[CalibrationBin] = []
    for index, (lower, upper) in enumerate(zip(bounds, bounds[1:])):
        members = [(confidence, correct) for confidence, correct in summaries
                   if lower <= confidence and (confidence <= upper if index == len(bounds) - 2 else confidence < upper)]
        bins.append(CalibrationBin(lower, upper, len(members),
                                   sum(value for value, _ in members) / len(members) if members else None,
                                   sum(correct for _, correct in members) / len(members) if members and known else None))
    return CalibrationSegment(
        len(rows), sum(correct for _, correct in summaries) / len(rows) if known else None,
        sum(confidence for confidence, _ in summaries) / len(rows),
        brier_total / len(rows) if known else None,
        loss_total / len(rows) if known and not zero_probability_count else None,
        zero_probability_count, tuple(bins),
    )


def describe_calibration(examples: Sequence[ScoredExample], bin_edges: Sequence[float]) -> CalibrationReport:
    """Summarize externally supplied probabilities for exactly one split.

    Bins and scores are supplied, not fitted. Multiclass Brier uses the sum of
    squared errors across classes. Tied maxima are conservatively counted as
    incorrect. OOD confidence is descriptive; no threshold or OOD correctness
    is inferred. No outputs attest provenance, review, quality or deployment.
    """
    if not examples or len(bin_edges) < 2 or any(not _finite_number(edge) for edge in bin_edges):
        raise ValueError("Nonempty examples and explicit finite bins are required")
    edges = tuple(float(edge) for edge in bin_edges)
    if edges[0] != 0 or edges[-1] != 1 or any(a >= b for a, b in zip(edges, edges[1:])):
        raise ValueError("Bins must increase from zero to one")
    rows: list[tuple[EvaluationExample, dict[str, float]]] = []
    seen: set[str] = set()
    split: str | None = None
    labels: frozenset[str] | None = None
    for item in examples:
        if not isinstance(item, ScoredExample) or not isinstance(item.outcome, EvaluationExample):
            raise ValueError("Invalid scored example")
        outcome = item.outcome
        if (not _label(outcome.example_id) or outcome.example_id in seen
                or outcome.split not in ("validation", "test", "ood")
                or not _label(outcome.operation) or not _label(outcome.risk)
                or (outcome.expected_intent is not None and not _label(outcome.expected_intent))
                or (outcome.predicted_intent is not None and not _label(outcome.predicted_intent))):
            raise ValueError("Invalid or duplicate evaluation metadata")
        if split is None:
            split = outcome.split
        if outcome.split != split or (split == "ood" and outcome.expected_intent is not None):
            raise ValueError("Mixed or inconsistent evaluation split")
        if not isinstance(item.probabilities, Mapping) or not item.probabilities:
            raise ValueError("Class probabilities are required")
        scores = dict(item.probabilities)
        if any(not _label(label) or not _finite_number(probability) or not 0 <= probability <= 1
               for label, probability in scores.items()):
            raise ValueError("Invalid class score")
        current_labels = frozenset(scores)
        if labels is None:
            labels = current_labels
        if labels != current_labels or abs(sum(scores.values()) - 1.0) > 1e-6:
            raise ValueError("Inconsistent or unnormalized class scores")
        if outcome.expected_intent is not None and outcome.expected_intent not in scores:
            raise ValueError("Expected class is absent from scores")
        seen.add(outcome.example_id)
        rows.append((outcome, scores))

    def pair(group: Sequence[tuple[EvaluationExample, dict[str, float]]]) -> tuple[CalibrationSegment | None, CalibrationSegment | None]:
        return (_segment([row for row in group if row[0].expected_intent is not None], edges, True),
                _segment([row for row in group if row[0].expected_intent is None], edges, False))

    known, unknown = pair(rows)
    operation = {key: pair([row for row in rows if row[0].operation == key]) for key in sorted({row[0].operation for row in rows})}
    risk = {key: pair([row for row in rows if row[0].risk == key]) for key in sorted({row[0].risk for row in rows})}
    return CalibrationReport(split, known, unknown, MappingProxyType(operation), MappingProxyType(risk))

