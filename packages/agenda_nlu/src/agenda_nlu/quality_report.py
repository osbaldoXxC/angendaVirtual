from dataclasses import dataclass
from typing import Literal, Mapping, Sequence
from types import MappingProxyType


@dataclass(frozen=True)
class EvaluationExample:
    """Externally labeled, de-identified outcome; no model is run here.

    ``expected_intent`` is None only for a truly out-of-domain example.
    ``predicted_intent`` is None only when the system declined the request.
    The caller supplies operation/risk labels and authenticates the evaluation
    corpus, split, annotations and model version independently.
    """

    example_id: str
    split: Literal["validation", "test", "ood"]
    expected_intent: str | None
    predicted_intent: str | None
    operation: str
    risk: str


@dataclass(frozen=True)
class LabelMetrics:
    support: int
    predicted: int
    true_positive: int
    precision: float | None
    recall: float | None
    f1: float | None


@dataclass(frozen=True)
class SegmentMetrics:
    examples: int
    in_domain: int
    out_of_domain: int
    accepted: int
    correct_intents: int
    correctly_rejected_ood: int
    accepted_ood: int
    coverage: float
    accuracy_on_all_in_domain: float | None
    selective_accuracy_in_domain: float | None
    ood_rejection_rate: float | None
    ood_false_accept_rate: float | None
    in_domain_rejection_rate: float | None
    macro_intent_f1: float | None
    per_intent: Mapping[str, LabelMetrics]


@dataclass(frozen=True)
class QualityReport:
    """Descriptive counts only; not evidence of an approved model or threshold."""

    split: Literal["validation", "test", "ood"]
    overall: SegmentMetrics
    by_operation: Mapping[str, SegmentMetrics]
    by_risk: Mapping[str, SegmentMetrics]
    by_operation_and_risk: Mapping[tuple[str, str], SegmentMetrics]


def _label(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip()) and value == value.strip()


def _ratio(numerator: int, denominator: int) -> float | None:
    return numerator / denominator if denominator else None


def _segment(examples: Sequence[EvaluationExample]) -> SegmentMetrics:
    labels = sorted({item.expected_intent for item in examples if item.expected_intent is not None}
                    | {item.predicted_intent for item in examples if item.predicted_intent is not None})
    metrics: dict[str, LabelMetrics] = {}
    for label in labels:
        support = sum(item.expected_intent == label for item in examples)
        predicted = sum(item.predicted_intent == label for item in examples)
        tp = sum(item.expected_intent == label and item.predicted_intent == label for item in examples)
        # An abstention counts as a false negative; an accepted OOD case counts
        # as a false positive for the predicted label. No empty-class score is invented.
        metrics[label] = LabelMetrics(support, predicted, tp, _ratio(tp, predicted),
                                      _ratio(tp, support), _ratio(2 * tp, support + predicted))
    known = [item for item in examples if item.expected_intent is not None]
    ood = [item for item in examples if item.expected_intent is None]
    known_accepted = [item for item in known if item.predicted_intent is not None]
    correct = sum(item.expected_intent == item.predicted_intent for item in known)
    rejected_ood = sum(item.predicted_intent is None for item in ood)
    accepted_ood = len(ood) - rejected_ood
    fscores = [metric.f1 for metric in metrics.values() if metric.f1 is not None]
    return SegmentMetrics(
        len(examples), len(known), len(ood), sum(item.predicted_intent is not None for item in examples),
        correct, rejected_ood, accepted_ood,
        sum(item.predicted_intent is not None for item in examples) / len(examples),
        _ratio(correct, len(known)), _ratio(correct, len(known_accepted)),
        _ratio(rejected_ood, len(ood)), _ratio(accepted_ood, len(ood)),
        _ratio(len(known) - len(known_accepted), len(known)),
        sum(fscores) / len(fscores) if fscores else None, MappingProxyType(metrics),
    )


def report_candidate_quality(examples: Sequence[EvaluationExample]) -> QualityReport:
    """Describe a single explicit evaluation split without fitting anything.

    No inferred labels, thresholds, training, calibration, split approval or
    provenance verification. Reject duplicates, missing metadata and mixed
    splits rather than silently dropping records. The trusted experiment system
    must keep train/validation/test/OOD disjoint and protect frozen holdout.
    """
    if not examples:
        raise ValueError("A nonempty labeled evaluation split is required")
    seen: set[str] = set()
    for item in examples:
        if (not isinstance(item, EvaluationExample) or not _label(item.example_id)
                or item.example_id in seen or item.split not in ("validation", "test", "ood")
                or not _label(item.operation) or not _label(item.risk)
                or (item.expected_intent is not None and not _label(item.expected_intent))
                or (item.predicted_intent is not None and not _label(item.predicted_intent))):
            raise ValueError("Invalid or duplicate evaluation metadata")
        seen.add(item.example_id)
    split = examples[0].split
    if any(item.split != split for item in examples):
        raise ValueError("Evaluation splits must not be mixed")
    if split == "ood" and any(item.expected_intent is not None for item in examples):
        raise ValueError("OOD split requires explicitly out-of-domain examples")
    by_operation = {key: _segment([item for item in examples if item.operation == key])
                    for key in sorted({item.operation for item in examples})}
    by_risk = {key: _segment([item for item in examples if item.risk == key])
               for key in sorted({item.risk for item in examples})}
    by_pair = {key: _segment([item for item in examples if (item.operation, item.risk) == key])
               for key in sorted({(item.operation, item.risk) for item in examples})}
    return QualityReport(split, _segment(examples), MappingProxyType(by_operation),
                         MappingProxyType(by_risk), MappingProxyType(by_pair))

# Entity evaluation is separate so the absence of span annotations is never
# confused with a reviewed example containing no entities.
from .review_agreement import Span


@dataclass(frozen=True)
class EntityEvaluationExample:
    example_id: str
    split: Literal["validation", "test", "ood"]
    expected_intent: str | None
    operation: str
    risk: str
    text_length: int
    expected: tuple[Span, ...]
    predicted: tuple[Span, ...]


@dataclass(frozen=True)
class EntityCounts:
    support: int
    predicted: int
    true_positive: int
    precision: float | None
    recall: float | None
    f1: float | None


@dataclass(frozen=True)
class EntitySegment:
    examples: int
    both_empty: int
    micro: EntityCounts
    macro_f1: float | None
    by_entity: Mapping[str, EntityCounts]


@dataclass(frozen=True)
class EntityQualityReport:
    split: Literal["validation", "test", "ood"]
    overall: EntitySegment
    by_intent: Mapping[str, EntitySegment]
    out_of_domain: EntitySegment | None
    by_operation: Mapping[str, EntitySegment]
    by_risk: Mapping[str, EntitySegment]
    by_operation_and_risk: Mapping[tuple[str, str], EntitySegment]


def _entity_segment(examples: Sequence[EntityEvaluationExample]) -> EntitySegment:
    labels = sorted({span.label for item in examples for span in item.expected + item.predicted})
    by_label: dict[str, EntityCounts] = {}
    for label in labels:
        support = sum(span.label == label for item in examples for span in item.expected)
        predicted = sum(span.label == label for item in examples for span in item.predicted)
        tp = sum(len({span for span in item.expected if span.label == label}
                     & {span for span in item.predicted if span.label == label}) for item in examples)
        by_label[label] = EntityCounts(support, predicted, tp, _ratio(tp, predicted),
                                       _ratio(tp, support), _ratio(2 * tp, support + predicted))
    support = sum(value.support for value in by_label.values())
    predicted = sum(value.predicted for value in by_label.values())
    tp = sum(value.true_positive for value in by_label.values())
    scores = [value.f1 for value in by_label.values() if value.f1 is not None]
    return EntitySegment(len(examples), sum(not item.expected and not item.predicted for item in examples),
                         EntityCounts(support, predicted, tp, _ratio(tp, predicted), _ratio(tp, support),
                                      _ratio(2 * tp, support + predicted)),
                         sum(scores) / len(scores) if scores else None, MappingProxyType(by_label))


def report_candidate_entity_quality(examples: Sequence[EntityEvaluationExample]) -> EntityQualityReport:
    """Count exact entity spans on one supplied split; never approve a model.

    Offsets use the annotation system's Python string convention and the caller
    must independently verify text identity, human annotations and split provenance.
    This report intentionally receives no text, predictions are never generated,
    and undefined metrics remain None.
    """
    if not examples:
        raise ValueError("A nonempty annotated evaluation split is required")
    seen: set[str] = set()
    for item in examples:
        if (not isinstance(item, EntityEvaluationExample) or not _label(item.example_id)
                or item.example_id in seen or item.split not in ("validation", "test", "ood")
                or (item.expected_intent is not None and not _label(item.expected_intent))
                or not _label(item.operation) or not _label(item.risk)
                or type(item.text_length) is not int or item.text_length < 0
                or not isinstance(item.expected, tuple) or not isinstance(item.predicted, tuple)):
            raise ValueError("Invalid entity evaluation metadata")
        seen.add(item.example_id)
        for spans in (item.expected, item.predicted):
            unique: set[Span] = set()
            for span in spans:
                if (not isinstance(span, Span) or type(span.start) is not int or type(span.end) is not int
                        or not _label(span.label) or not 0 <= span.start < span.end <= item.text_length
                        or span in unique):
                    raise ValueError("Invalid or duplicate entity span")
                unique.add(span)
    split = examples[0].split
    if any(item.split != split for item in examples):
        raise ValueError("Evaluation splits must not be mixed")
    if split == "ood" and any(item.expected_intent is not None for item in examples):
        raise ValueError("OOD split requires explicitly out-of-domain examples")
    intent_labels = sorted({item.expected_intent for item in examples if item.expected_intent is not None})
    by_intent = {label: _entity_segment([item for item in examples if item.expected_intent == label])
                 for label in intent_labels}
    unknown = [item for item in examples if item.expected_intent is None]
    by_operation = {key: _entity_segment([item for item in examples if item.operation == key])
                    for key in sorted({item.operation for item in examples})}
    by_risk = {key: _entity_segment([item for item in examples if item.risk == key])
               for key in sorted({item.risk for item in examples})}
    by_pair = {key: _entity_segment([item for item in examples if (item.operation, item.risk) == key])
               for key in sorted({(item.operation, item.risk) for item in examples})}
    return EntityQualityReport(split, _entity_segment(examples), MappingProxyType(by_intent),
                               _entity_segment(unknown) if unknown else None, MappingProxyType(by_operation),
                               MappingProxyType(by_risk), MappingProxyType(by_pair))
