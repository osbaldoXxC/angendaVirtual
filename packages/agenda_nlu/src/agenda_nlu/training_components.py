"""Manual training primitives only; no data loading, optimizer or training loop.

Callers own split provenance and must fit vocabularies using train examples only.
These functions never derive labels or update a tokenizer or model.
"""

from dataclasses import dataclass
from math import isfinite
from typing import Literal, NamedTuple, Sequence

import torch
from torch import Tensor
from torch.nn import functional as F

from .models import ModelOutput


@dataclass(frozen=True)
class LabeledExample:
    split: Literal["train"]
    token_ids: tuple[int, ...]
    intention_id: int
    tag_ids: tuple[int, ...]


@dataclass(frozen=True)
class BatchConfig:
    vocab_size: int
    pad_id: int
    intention_count: int
    tag_count: int
    max_sequence_length: int
    max_batch_size: int


class TrainingBatch(NamedTuple):
    token_ids: Tensor
    token_mask: Tensor
    intention_ids: Tensor
    tag_ids: Tensor


def collate_train(examples: Sequence[LabeledExample], config: BatchConfig) -> TrainingBatch:
    """Right-pad explicit train examples; reject long input rather than truncate."""
    sizes = (config.vocab_size, config.intention_count, config.tag_count,
             config.max_sequence_length, config.max_batch_size)
    if any(type(value) is not int or value <= 0 for value in sizes):
        raise ValueError("Batch limits and cardinalities must be positive integers")
    if type(config.pad_id) is not int or not 0 <= config.pad_id < config.vocab_size:
        raise ValueError("Invalid padding ID")
    if not examples or len(examples) > config.max_batch_size:
        raise ValueError("Batch size outside configured limits")
    for example in examples:
        if not isinstance(example, LabeledExample) or example.split != "train":
            raise ValueError("Only explicitly designated train examples may be batched")
        if (not isinstance(example.token_ids, tuple) or not isinstance(example.tag_ids, tuple) or
                not example.token_ids or len(example.token_ids) != len(example.tag_ids) or
                len(example.token_ids) > config.max_sequence_length):
            raise ValueError("Token and label lengths must match configured bounds")
        if type(example.intention_id) is not int or not 0 <= example.intention_id < config.intention_count:
            raise ValueError("Invalid intention label")
        if any(type(token) is not int or token == config.pad_id or not 0 <= token < config.vocab_size for token in example.token_ids):
            raise ValueError("Invalid non-padding token")
        if any(type(tag) is not int or not 0 <= tag < config.tag_count for tag in example.tag_ids):
            raise ValueError("Invalid token label")
    length = max(len(example.token_ids) for example in examples)
    token_ids = torch.full((len(examples), length), config.pad_id, dtype=torch.long)
    token_mask = torch.zeros((len(examples), length), dtype=torch.bool)
    # This filler is never passed to cross entropy for masked positions.
    tag_ids = torch.zeros((len(examples), length), dtype=torch.long)
    for index, example in enumerate(examples):
        count = len(example.token_ids)
        token_ids[index, :count] = torch.tensor(example.token_ids, dtype=torch.long)
        token_mask[index, :count] = True
        tag_ids[index, :count] = torch.tensor(example.tag_ids, dtype=torch.long)
    intention_ids = torch.tensor([example.intention_id for example in examples], dtype=torch.long)
    return TrainingBatch(token_ids, token_mask, intention_ids, tag_ids)


@dataclass(frozen=True)
class LossConfig:
    intention_weight: float
    tag_weight: float
    rejection_intent_id: int | None = None


class LossOutput(NamedTuple):
    total: Tensor
    intention: Tensor
    tags: Tensor


def multitask_cross_entropy(output: ModelOutput, batch: TrainingBatch, config: LossConfig) -> LossOutput:
    """Mean CE per example plus mean CE over valid tokens, weighted explicitly."""
    if (not isfinite(config.intention_weight) or not isfinite(config.tag_weight) or
            config.intention_weight < 0 or config.tag_weight < 0 or
            config.intention_weight + config.tag_weight <= 0):
        raise ValueError("Loss weights must be finite, nonnegative and not both zero")
    if (batch.token_mask.dtype != torch.bool or output.token_mask.dtype != torch.bool or
            not torch.equal(output.token_mask, batch.token_mask) or
            batch.token_ids.shape != batch.token_mask.shape or batch.tag_ids.shape != batch.token_mask.shape or
            output.tag_logits.ndim != 3 or output.tag_logits.shape[:2] != batch.token_mask.shape or
            output.intention_logits.ndim != 2 or output.intention_logits.shape[0] != batch.token_mask.shape[0] or
            batch.intention_ids.shape != (batch.token_mask.shape[0],) or
            batch.intention_ids.dtype != torch.long or batch.tag_ids.dtype != torch.long or
            not torch.any(batch.token_mask)):
        raise ValueError("Output and batch dimensions or masks do not match")
    if (config.rejection_intent_id is not None and
            (type(config.rejection_intent_id) is not int or
             not 0 <= config.rejection_intent_id < output.intention_logits.shape[1])):
        raise ValueError("Invalid rejection intention ID")
    if torch.any((batch.tag_ids[batch.token_mask] < 0) |
                 (batch.tag_ids[batch.token_mask] >= output.tag_logits.shape[2])):
        raise ValueError("Invalid token label")
    intent_loss = F.cross_entropy(output.intention_logits, batch.intention_ids)
    mask = batch.token_mask
    if config.rejection_intent_id is not None:
        mask = mask & (batch.intention_ids != config.rejection_intent_id).unsqueeze(1)
    # A zero-valued gradient still lets AdamW decay or move the entity head.
    # Keep the whole branch disconnected for rejection-only batches.
    tag_loss = (F.cross_entropy(output.tag_logits[mask], batch.tag_ids[mask]) if torch.any(mask)
                else output.tag_logits.new_zeros(()))
    return LossOutput(config.intention_weight * intent_loss + config.tag_weight * tag_loss, intent_loss, tag_loss)
