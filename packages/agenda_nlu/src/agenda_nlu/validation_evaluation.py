"""Validation-only evaluation of candidate annotations and model inference.

The caller must authenticate dataset, splits, catalogs and metadata separately.
No corpus approval, confidence threshold, action, or model selection is implied.
"""
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from .candidate_dataset import CandidateDataset
from .inference import InvalidBioPrediction, infer_batch
from .models import RecurrentMultitask, TransformerMultitask
from .quality_report import (EntityEvaluationExample, EntityQualityReport, EvaluationExample,
                             QualityReport, report_candidate_entity_quality, report_candidate_quality)
from .review_agreement import Span
from .tokenizers import FrozenTokenizer


@dataclass(frozen=True)
class EvaluationMetadata:
    operation: str
    risk: str


@dataclass(frozen=True)
class ValidationReport:
    intents: QualityReport
    # Invalid BIO outputs have no trustworthy spans and are excluded here.
    entities_for_decoded: EntityQualityReport | None
    invalid_bio_ids: tuple[str, ...]


def evaluate_validation(model: RecurrentMultitask | TransformerMultitask, tokenizer: FrozenTokenizer,
                        dataset: CandidateDataset, intent_ids: Mapping[str, int], tag_ids: Mapping[str, int],
                        metadata: Mapping[str, EvaluationMetadata], *, validation_ids: Sequence[str],
                        batch_size: int, max_sequence_length: int) -> ValidationReport:
    """Infer validation selections and report intent and decoded entity quality.

    Invalid BIO predictions are explicit intent rejections, never threshold-based
    abstentions. Entity metrics cover decoded examples only; their count and the
    rejected IDs expose the denominator. Other inference errors abort evaluation.
    """
    if not isinstance(dataset, CandidateDataset):
        raise TypeError("A candidate dataset is required")
    assignments, groups = dataset.split.assignments, dataset.split.group_ids
    if dataset.split.holdout_status != "frozen-input":
        raise ValueError("A previously frozen holdout is required")
    if dataset.annotations.keys() != assignments.keys() or dataset.annotations.keys() != groups.keys():
        raise ValueError("Annotation, split and group identities must match")
    group_splits = {}
    for key, split in assignments.items():
        group = groups[key]
        if (not isinstance(key, str) or not key or split not in {"train", "validation", "test", "holdout"} or
                not isinstance(group, str) or not group or (group in group_splits and group_splits[group] != split)):
            raise ValueError("Invalid partition or connected group")
        group_splits[group] = split
    if (isinstance(validation_ids, (str, bytes)) or not isinstance(validation_ids, Sequence) or not validation_ids or
            any(not isinstance(key, str) or key not in assignments for key in validation_ids) or
            len(set(validation_ids)) != len(validation_ids) or
            any(assignments[key] != "validation" for key in validation_ids)):
        raise ValueError("Only distinct validation identities may be evaluated")
    if (type(batch_size) is not int or batch_size <= 0 or type(max_sequence_length) is not int or max_sequence_length <= 0):
        raise ValueError("Explicit positive batch and sequence limits are required")
    if (not isinstance(intent_ids, Mapping) or not intent_ids or
            any(not isinstance(label, str) or not label or label != label.strip() or type(index) is not int
                for label, index in intent_ids.items()) or
            len(intent_ids) != model.config.intention_count or set(intent_ids.values()) != set(range(len(intent_ids)))):
        raise ValueError("A complete contiguous intent catalog is required")
    if not isinstance(metadata, Mapping):
        raise ValueError("Explicit operation and risk metadata are required")
    ids = sorted(validation_ids)
    intent_records = []
    entity_records = []
    # Validate every selected reference and its metadata before any inference.
    for key in ids:
        annotation = dataset.annotations[key]
        details = metadata.get(key)
        if (annotation.example_id != key or annotation.intent not in intent_ids or
                not isinstance(annotation.text, str) or not isinstance(details, EvaluationMetadata)):
            raise ValueError("Invalid validation annotation or metadata")
        intent_records.append(EvaluationExample(key, "validation", annotation.intent, None, details.operation, details.risk))
        entity_records.append(EntityEvaluationExample(key, "validation", annotation.intent, details.operation,
                                                       details.risk, len(annotation.text), annotation.spans, ()))
    report_candidate_quality(intent_records)
    report_candidate_entity_quality(entity_records)
    inverse_intents = {index: label for label, index in intent_ids.items()}
    predictions = {}
    rejected = []

    def predict(keys: list[str]) -> None:
        try:
            results = infer_batch(model, tokenizer, [dataset.annotations[key].text for key in keys], tag_ids,
                                  max_batch_size=batch_size, max_sequence_length=max_sequence_length)
        except InvalidBioPrediction:
            if len(keys) == 1:
                rejected.append(keys[0])
                return
            middle = len(keys) // 2
            predict(keys[:middle])
            predict(keys[middle:])
            return
        for key, result in zip(keys, results):
            predictions[key] = result

    for start in range(0, len(ids), batch_size):
        predict(ids[start:start + batch_size])
    intent_results = []
    entity_results = []
    for record, entity in zip(intent_records, entity_records):
        result = predictions.get(record.example_id)
        intent_results.append(EvaluationExample(record.example_id, "validation", record.expected_intent,
                                                None if result is None else inverse_intents[int(result.intention_logits.argmax().item())],
                                                record.operation, record.risk))
        if result is not None:
            spans = tuple(Span(span.start, span.end, span.entity_type) for span in result.spans)
            entity_results.append(EntityEvaluationExample(entity.example_id, "validation", entity.expected_intent,
                                                           entity.operation, entity.risk, entity.text_length,
                                                           entity.expected, spans))
    return ValidationReport(report_candidate_quality(intent_results),
                            report_candidate_entity_quality(entity_results) if entity_results else None,
                            tuple(rejected))
