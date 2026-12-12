"""Candidate inter-annotator agreement on supplied independent reviews.

No examples are collected, reviews manufactured, decisions approved, or files
written. This module computes descriptive metrics only; thresholds and metric
selection are outside its scope.
"""
from collections import Counter
from dataclasses import dataclass
from typing import Mapping, Sequence


@dataclass(frozen=True, order=True)
class Span:
    start: int
    end: int
    label: str


@dataclass(frozen=True)
class Review:
    example_id: str
    reviewer_id: str
    text_length: int
    intent: str
    spans: tuple[Span, ...]


@dataclass(frozen=True)
class Counts:
    true_positive: int
    false_positive: int
    false_negative: int
    precision: float | None
    recall: float | None
    f1: float | None


@dataclass(frozen=True)
class Agreement:
    examples: int
    observed_intent_agreement: float
    expected_intent_agreement: float
    cohen_kappa: float | None
    entity_micro: Counts
    entity_by_label: Mapping[str, Counts]
    entity_macro_f1: float | None
    entities_both_empty: int


def _counts(tp: int, fp: int, fn: int) -> Counts:
    precision = tp / (tp + fp) if tp + fp else None
    recall = tp / (tp + fn) if tp + fn else None
    # F1 is defined from counts even when exactly one denominator is zero.
    f1 = 2 * tp / (2 * tp + fp + fn) if 2 * tp + fp + fn else None
    return Counts(tp, fp, fn, precision, recall, f1)


def _index(reviews: Sequence[Review]) -> dict[str, Review]:
    result: dict[str, Review] = {}
    for review in reviews:
        if (not isinstance(review, Review) or not isinstance(review.example_id, str) or not review.example_id
                or not isinstance(review.reviewer_id, str) or not review.reviewer_id
                or type(review.text_length) is not int or review.text_length < 0
                or not isinstance(review.intent, str) or not review.intent or not isinstance(review.spans, tuple)):
            raise ValueError("Review identity, length, intention and spans are required")
        if review.example_id in result:
            raise ValueError("Duplicate example in one review set")
        seen: set[Span] = set()
        for span in review.spans:
            if (not isinstance(span, Span) or type(span.start) is not int or type(span.end) is not int
                    or not isinstance(span.label, str) or not span.label
                    or not 0 <= span.start < span.end <= review.text_length):
                raise ValueError("Invalid entity span")
            if span in seen:
                raise ValueError("Duplicate entity span")
            seen.add(span)
        result[review.example_id] = review
    return result


def compare_independent_reviews(left: Sequence[Review], right: Sequence[Review]) -> Agreement:
    """Compare exact spans and intents for the same examples before consensus.

    Callers must establish independent human provenance and text identity; this
    function checks matching IDs/lengths and distinct reviewers, not whether a
    human actually reviewed a sample. Left is the reference only for precision
    and recall; exact F1 and intent agreement are symmetric. Empty-entity pairs
    are reported separately and do not count as true-positive entities.
    """
    a, b = _index(left), _index(right)
    if not a or a.keys() != b.keys():
        raise ValueError("Both review sets must contain the same nonempty example IDs")
    first = Counter[str](); second = Counter[str]()
    exact_intents = 0; empty_pairs = 0
    per_label: dict[str, list[int]] = {}
    for example_id, reference in a.items():
        candidate = b[example_id]
        if reference.reviewer_id == candidate.reviewer_id or reference.text_length != candidate.text_length:
            raise ValueError("Reviews must have distinct reviewers and matching text length")
        first[reference.intent] += 1; second[candidate.intent] += 1
        exact_intents += reference.intent == candidate.intent
        expected, predicted = set(reference.spans), set(candidate.spans)
        empty_pairs += not expected and not predicted
        for span in expected | predicted:
            counts = per_label.setdefault(span.label, [0, 0, 0])
            if span in expected and span in predicted: counts[0] += 1
            elif span in predicted: counts[1] += 1
            else: counts[2] += 1
    total = len(a)
    observed = exact_intents / total
    expected_agreement = sum(first[label] * second[label] for label in first.keys() | second.keys()) / (total * total)
    kappa = (observed - expected_agreement) / (1 - expected_agreement) if expected_agreement < 1 else None
    by_label = {label: _counts(*values) for label, values in sorted(per_label.items())}
    tp = sum(values[0] for values in per_label.values())
    fp = sum(values[1] for values in per_label.values())
    fn = sum(values[2] for values in per_label.values())
    defined = [counts.f1 for counts in by_label.values() if counts.f1 is not None]
    return Agreement(total, observed, expected_agreement, kappa, _counts(tp, fp, fn), by_label,
                     sum(defined) / len(defined) if defined else None, empty_pairs)
