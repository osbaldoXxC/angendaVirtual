"""Validation-only evaluation of candidate annotations and model inference.

The caller must authenticate dataset, splits, catalogs and metadata separately.
No corpus approval, confidence threshold, action, or model selection is implied.
"""
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from dataclasses import fields, is_dataclass
from hashlib import sha256
import json
from pathlib import Path

from .candidate_dataset import CandidateDataset
from .inference import InvalidBioPrediction, infer_batch
from .models import RecurrentMultitask, TransformerMultitask
from .quality_report import (EntityEvaluationExample, EntityQualityReport, EvaluationExample,
                             QualityReport, report_candidate_entity_quality, report_candidate_quality)
from .review_agreement import Span
from .tokenizers import FrozenTokenizer


def _accepted_known_intent(logits, known_indices, inverse):
    """Choose a known intent after the separate rejection score has passed."""
    if not known_indices:
        raise ValueError("At least one known intent is required")
    index = known_indices[int(logits[known_indices].argmax().item())]
    return inverse[index]


def evaluate_development(path: Path, expected_sha256: str, proposal_sha: str) -> dict:
    """Reproduce T-024a candidates and evaluate only weak validation rows."""
    import torch
    from torch.nn import functional as F
    from .bio_alignment import bio_ids_to_spans
    from .models import ModelConfig
    from .rejection_probe import _PROPOSAL_THRESHOLDS, _TEMPORAL_SLOTS
    from .scope_policy import require_training_scope
    from .semantic_catalog import load_catalog
    from .tokenizers import VocabularyConfig, build_from_train
    from .training_comparison import BATCH_SIZE, MAX_WORDS, _encode
    from .training_components import BatchConfig, LabeledExample, LossConfig, collate_train
    from .training_loop import LoopConfig, ValidationExample, train_from_scratch
    from .training_step import TrainingStepConfig
    from .weak_training import SEEDS, TEMPERATURES, load_records

    if proposal_sha != "a94d65e9ba76a123d9253d8293d7bdf379a5d0e9":
        raise ValueError("Unexpected T-024a proposal SHA")
    frozen_sha = "a35a9426d849bf11cb2706ebf9ecaab2692d489899524ed442c4caa59e37168a"
    if expected_sha256 != frozen_sha or sha256(path.read_bytes()).hexdigest() != frozen_sha:
        raise ValueError("Development hash mismatch")
    rows, actual = load_records(path, development_only=True)
    if actual != frozen_sha:
        raise ValueError("Development changed during read")
    train = [r for r in rows if r.split == "train"]
    validation = [r for r in rows if r.split == "validation"]
    require_training_scope(train)
    catalog = load_catalog(require_product_approval=True)
    intents = {name: i for i, name in enumerate(sorted(catalog["intents"]))}
    inverse = {i: name for name, i in intents.items()}
    names = ["O"] + [p + label for label in sorted(catalog["entities"]) for p in ("B-", "I-")]
    tags = {label: i for i, label in enumerate(names)}
    reject = intents["OUT_OF_SCOPE"]
    known_indices = [i for i in intents.values() if i != reject]
    tokenizer = build_from_train((r.text for r in train),
                                 VocabularyConfig("word", "<pad>", "<unk>", (), 1, 12000))
    training = [LabeledExample("train", ids, intent, bio)
                for _, _, ids, intent, bio in _encode(train, tokenizer, intents, tags)]
    encoded = list(_encode(validation, tokenizer, intents, tags))
    valid = [ValidationExample("validation", ids, intent, bio) for _, _, ids, intent, bio in encoded]
    if any(x.intention_id == reject for x in valid):
        raise ValueError("Expected known-only validation as in T-024a")
    sizes = (len(tokenizer.vocabulary), tokenizer.pad_id, len(intents), len(tags))
    config = BatchConfig(*sizes, MAX_WORDS, BATCH_SIZE)
    model_config = ModelConfig(*sizes, 32, 24, 1, 0.1)
    step = TrainingStepConfig(LossConfig(1.0, 1.0, reject), 1.0, True)
    risk_by_kind = {"query": "query", "dialogue": "dialogue", "mutation": "mutation_proposal",
                    "approval": "owner_approval", "unsupported": "out_of_scope"}
    if any(catalog["intents"][r.intent]["kind"] not in risk_by_kind for r in validation):
        raise ValueError("Unknown catalog operation")

    def plain(value):
        if is_dataclass(value):
            return {field.name: plain(getattr(value, field.name)) for field in fields(value)}
        if isinstance(value, Mapping):
            return {("|".join(k) if isinstance(k, tuple) else k): plain(v) for k, v in value.items()}
        if isinstance(value, (list, tuple)):
            return [plain(v) for v in value]
        return value

    target = torch.tensor([x.intention_id for x in valid])
    runs = []
    previous_threads = torch.get_num_threads()
    try:
        torch.set_num_threads(1)
        for seed in SEEDS:
            loop = LoopConfig(seed, 3, BATCH_SIZE, 2, 0.006, 0.0001, step)
            trained = train_from_scratch("bigru", model_config, config, loop, training, valid)
            logits = []
            decoded = []
            invalid_ids = []
            with torch.inference_mode():
                for start in range(0, len(encoded), BATCH_SIZE):
                    chunk = encoded[start:start + BATCH_SIZE]
                    batch = collate_train([LabeledExample("train", ids, intent, bio)
                                           for _, _, ids, intent, bio in chunk], config)
                    output = trained.model(batch.token_ids, batch.token_mask)
                    logits.append(output.intention_logits)
                    for index, (row, tokens, _, _, _) in enumerate(chunk):
                        try:
                            spans = bio_ids_to_spans(row.text, tokens,
                                                     output.tag_logits[index, :len(tokens)].argmax(-1).tolist(), tags)
                            decoded.append(tuple(Span(s.start, s.end, s.entity_type) for s in spans))
                        except ValueError:
                            decoded.append(None)
                            invalid_ids.append(row.id)
            logits = torch.cat(logits)
            temperature = min(TEMPERATURES, key=lambda value: F.cross_entropy(logits / value, target).item())
            probs = torch.softmax(logits / temperature, dim=1)
            methods = {"one_minus_max_known": 1 - probs[:, known_indices].max(dim=1).values,
                       "explicit_ood": probs[:, reject]}
            comparisons = []
            for method, scores in methods.items():
                for threshold in _PROPOSAL_THRESHOLDS:
                    intent_rows, entity_rows = [], []
                    score_rejected = 0
                    for i, row in enumerate(validation):
                        kind = catalog["intents"][row.intent]["kind"]
                        temporal = any(s.entity_type in _TEMPORAL_SLOTS for s in row.spans)
                        risk = risk_by_kind[kind] + ("|temporal" if temporal else "|non_temporal")
                        rejected = bool(scores[i] >= threshold)
                        score_rejected += rejected
                        predicted = None if rejected or decoded[i] is None else _accepted_known_intent(logits[i], known_indices, inverse)
                        intent_rows.append(EvaluationExample(row.id, "validation", row.intent, predicted, kind, risk))
                        if predicted is not None:
                            expected = tuple(Span(s.start, s.end, s.entity_type) for s in row.spans)
                            entity_rows.append(EntityEvaluationExample(row.id, "validation", row.intent, kind, risk,
                                                                       len(row.text), expected, decoded[i]))
                    comparisons.append({"method": method, "candidate_threshold": threshold,
                                        "score_rejected": score_rejected,
                                        "intents": plain(report_candidate_quality(intent_rows)),
                                        "entities_decoded_accepted": plain(report_candidate_entity_quality(entity_rows))
                                        if entity_rows else None})
            runs.append({"seed": seed, "best_epoch": trained.best_epoch, "temperature": temperature,
                         "invalid_bio_count": len(invalid_ids), "invalid_bio_ids": invalid_ids,
                         "comparisons": comparisons})
    finally:
        torch.set_num_threads(previous_threads)
    return {"proposal_sha": proposal_sha, "development_sha256": actual,
            "validation_sha256": sha256(json.dumps([r.id for r in validation], separators=(",", ":")).encode()).hexdigest(),
            "scope": "Weak validation, exploratory; thresholds are candidates, not approved.",
            "accepted_intent_policy": "After score acceptance, choose the maximum among known intents only; invalid BIO abstains.",
            "risk_definition": "Catalog operation kind crossed with temporal-label presence; not an approved risk level.",
            "train_count": len(train), "validation_count": len(validation), "runs": runs,
            "test_evaluated": False, "holdout_evaluated": False, "activated": False}


def main():
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--development-file", type=Path, required=True)
    parser.add_argument("--development-sha256", required=True)
    parser.add_argument("--proposal-sha", required=True)
    args = parser.parse_args()
    print(json.dumps(evaluate_development(args.development_file, args.development_sha256, args.proposal_sha),
                     ensure_ascii=False, allow_nan=False, sort_keys=True))


if __name__ == "__main__":
    main()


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
