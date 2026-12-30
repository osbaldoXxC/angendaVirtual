"""Exact entity evaluation on a single held-out split, without retaining text."""
from dataclasses import dataclass
from typing import Literal, Mapping, Sequence
from math import sqrt
from statistics import fmean

from .bio_alignment import EntitySpan, bio_ids_to_spans
from .quality_report import EntityEvaluationExample, EntityQualityReport, report_candidate_entity_quality
from .review_agreement import Span
from .tokenizers import TokenSpan


@dataclass(frozen=True)
class EntityPrediction:
    example_id: str
    split: Literal["validation", "test", "ood"]
    text: str
    expected: tuple[EntitySpan, ...]
    tokens: tuple[TokenSpan, ...]
    predicted_bio: tuple[str, ...]
    expected_intent: str | None
    operation: str
    risk: str


@dataclass(frozen=True)
class EntityReport:
    exact_sequences: int
    quality: EntityQualityReport


def summarize_label_trials(trials: Sequence[Mapping[str, tuple[int, int, int]]]) -> dict:
    """Summarize per-label (TP, predicted, support) counts over ordered trials."""
    if not trials:
        raise ValueError("At least one trial is required")
    labels = dict.fromkeys(label for trial in trials for label in trial)
    result = {}
    for label in labels:
        counts, scores = [], []
        for trial in trials:
            tp, predicted, support = trial.get(label, (0, 0, 0))
            if any(type(value) is not int or value < 0 for value in (tp, predicted, support)) or tp > min(predicted, support):
                raise ValueError("Invalid label trial counts")
            counts.append({"true_positive": tp, "predicted": predicted, "support": support})
            denom = predicted + support
            scores.append(None if denom == 0 else 2 * tp / denom)
        defined = [score for score in scores if score is not None]
        mean = fmean(defined) if defined else None
        sd = sqrt(sum((score - mean) ** 2 for score in defined) / len(defined)) if defined else None
        result[label] = {"counts": counts, "f1": scores, "mean_f1": mean, "population_sd_f1": sd}
    return result


def _as_span(entity: EntitySpan) -> Span:
    return Span(entity.start, entity.end, entity.entity_type)


def evaluate_entities(rows: Sequence[EntityPrediction], catalog: Mapping[str, int]) -> EntityReport:
    """Decode model BIO output against original annotations, independent of tokenization."""
    outcomes = []
    exact = 0
    for row in rows:
        if any(label not in catalog for label in row.predicted_bio):
            raise ValueError("Unknown predicted label")
        ids = tuple(catalog[label] for label in row.predicted_bio)
        predicted = bio_ids_to_spans(row.text, row.tokens, ids, catalog)
        end = 0
        for span in row.expected:
            if (not isinstance(span, EntitySpan) or type(span.start) is not int or
                    type(span.end) is not int or span.start < end or
                    not isinstance(span.entity_type, str) or "B-" + span.entity_type not in catalog):
                raise ValueError("Invalid reference span")
            end = span.end
        exact += row.expected == predicted
        outcomes.append(EntityEvaluationExample(
            row.example_id, row.split, row.expected_intent, row.operation, row.risk, len(row.text),
            tuple(map(_as_span, row.expected)), tuple(map(_as_span, predicted))))
    return EntityReport(exact, report_candidate_entity_quality(outcomes))
