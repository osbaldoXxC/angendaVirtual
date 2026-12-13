"""Exact entity evaluation on a single held-out split, without retaining text."""
from collections import Counter
from dataclasses import dataclass
from types import MappingProxyType
from typing import Literal, Mapping, Sequence

from .bio_alignment import EntitySpan, bio_ids_to_spans
from .quality_report import LabelMetrics
from .tokenizers import TokenSpan


@dataclass(frozen=True)
class EntityPrediction:
    example_id: str
    split: Literal["validation", "test", "ood"]
    text: str
    expected: tuple[EntitySpan, ...]
    tokens: tuple[TokenSpan, ...]
    predicted_bio: tuple[str, ...]


@dataclass(frozen=True)
class EntityReport:
    split: str
    examples: int
    exact_sequences: int
    micro: LabelMetrics
    per_entity: Mapping[str, LabelMetrics]


def _metrics(gold: int, predicted: int, hits: int) -> LabelMetrics:
    return LabelMetrics(gold, predicted, hits, hits / predicted if predicted else None,
                        hits / gold if gold else None,
                        2 * hits / (gold + predicted) if gold + predicted else None)


def evaluate_entities(rows: Sequence[EntityPrediction], catalog: Mapping[str, int]) -> EntityReport:
    """Score original offsets, allowing different tokenizations across models."""
    if not rows or rows[0].split not in ("validation", "test", "ood"):
        raise ValueError("A held-out split is required")
    split = rows[0].split
    seen: set[str] = set()
    support, predictions, matches = Counter(), Counter(), Counter()
    exact = 0
    for row in rows:
        if (row.split != split or not isinstance(row.example_id, str) or
                not row.example_id.strip() or row.example_id != row.example_id.strip()
                or row.example_id in seen):
            raise ValueError("Mixed splits or invalid example ID")
        seen.add(row.example_id)
        if any(label not in catalog for label in row.predicted_bio):
            raise ValueError("Unknown predicted label")
        ids = tuple(catalog[label] for label in row.predicted_bio)
        predicted = set(bio_ids_to_spans(row.text, row.tokens, ids, catalog))
        end = 0
        for span in row.expected:
            if (not isinstance(span, EntitySpan) or type(span.start) is not int or
                    type(span.end) is not int or not end <= span.start < span.end <= len(row.text)
                    or not isinstance(span.entity_type, str) or not span.entity_type.strip()
                    or span.entity_type.strip() != span.entity_type or "B-" + span.entity_type not in catalog):
                raise ValueError("Invalid reference span")
            end = span.end
        gold = set(row.expected)
        exact += gold == predicted
        support.update(span.entity_type for span in gold)
        predictions.update(span.entity_type for span in predicted)
        matches.update(span.entity_type for span in gold & predicted)
    by_type = {key: _metrics(support[key], predictions[key], matches[key])
               for key in sorted(support.keys() | predictions.keys())}
    return EntityReport(split, len(seen), exact,
                        _metrics(support.total(), predictions.total(), matches.total()),
                        MappingProxyType(by_type))
