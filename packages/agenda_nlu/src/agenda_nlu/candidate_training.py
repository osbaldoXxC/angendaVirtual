"""Connect prepared candidate features to a single explicit training run.

Split assignments and provenance must come from a trusted source. Structural
checks cannot establish corpus approval or detect forged assignment records.
"""
from collections.abc import Sequence
from dataclasses import replace
from typing import Literal

from .candidate_features import CandidateFeatures, FeatureDataset
from .grouped_split import SplitAssignments
from .models import ModelConfig
from .training_components import BatchConfig, LabeledExample
from .training_loop import LoopConfig, TrainingResult, ValidationExample, train_from_scratch


def train_candidate(architecture: Literal["bigru", "bilstm", "transformer"],
                    model_config: ModelConfig, batch_config: BatchConfig, config: LoopConfig,
                    features: FeatureDataset, splits: SplitAssignments, *,
                    train_ids: Sequence[str], validation_ids: Sequence[str]) -> TrainingResult:
    """Train using explicitly selected train and validation features only.

    Test and holdout features may be present in the dataset, but cannot be
    selected. This function does not verify external review or approval evidence.
    """
    if not isinstance(features, FeatureDataset) or not isinstance(splits, SplitAssignments):
        raise TypeError("Candidate features and their split assignments are required")
    if (features.holdout_status != "frozen-input" or splits.holdout_status != "frozen-input"):
        raise ValueError("A previously frozen holdout is required")
    if features.examples.keys() != splits.assignments.keys() or features.examples.keys() != splits.group_ids.keys():
        raise ValueError("Feature, partition and group identities must match")
    group_splits = {}
    for example_id, item in features.examples.items():
        split = splits.assignments[example_id]
        group = splits.group_ids[example_id]
        if (not isinstance(example_id, str) or not example_id or
                not isinstance(item, CandidateFeatures) or item.example_id != example_id or
                split not in {"train", "validation", "test", "holdout"} or item.split != split or
                not isinstance(group, str) or not group or
                (group in group_splits and group_splits[group] != split)):
            raise ValueError("Inconsistent example, partition or connected group")
        group_splits[group] = split
    if (len(features.tokenizer.vocabulary) != batch_config.vocab_size or
            features.tokenizer.pad_id != batch_config.pad_id):
        raise ValueError("Tokenizer and batch vocabulary must agree")
    rejection_id = features.rejection_intent_id
    if rejection_id is not None and (type(rejection_id) is not int or
                                      not 0 <= rejection_id < batch_config.intention_count):
        raise ValueError("Invalid rejection intention ID")
    selections = []
    for ids, expected in ((train_ids, "train"), (validation_ids, "validation")):
        if isinstance(ids, (str, bytes)) or not isinstance(ids, Sequence) or not ids:
            raise ValueError("Explicit nonempty partition selections are required")
        if any(not isinstance(key, str) or key not in features.examples for key in ids):
            raise ValueError("Unknown selected example")
        if len(set(ids)) != len(ids) or any(splits.assignments[key] != expected for key in ids):
            raise ValueError("Duplicate or cross-partition example selection")
        selections.append([features.examples[key] for key in sorted(ids)])
    train_rows = [LabeledExample("train", x.token_ids, x.intent_id, x.tag_ids) for x in selections[0]]
    validation_rows = [ValidationExample("validation", x.token_ids, x.intent_id, x.tag_ids) for x in selections[1]]
    loss = replace(config.step.loss, rejection_intent_id=rejection_id)
    configured = replace(config, step=replace(config.step, loss=loss))
    return train_from_scratch(architecture, model_config, batch_config, configured, train_rows, validation_rows)
