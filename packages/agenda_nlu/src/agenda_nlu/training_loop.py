"""Explicit, CPU-only training of a newly initialized multitask candidate.

This is a primitive, not an approval, campaign, data loader, or model publisher.
The caller is responsible for corpus authorization, frozen disjoint splits and
train-only vocabulary construction. Reproducibility is scoped to the same
PyTorch version, hardware and settings; concurrent calls are not supported.
"""

from dataclasses import dataclass
from math import isfinite
from typing import Literal, Sequence

import torch
from torch import nn

from .models import ModelConfig, create_model
from .training_components import BatchConfig, LabeledExample, collate_train, multitask_cross_entropy
from .training_step import TrainingStepConfig, train_step


@dataclass(frozen=True)
class ValidationExample:
    split: Literal["validation"]
    token_ids: tuple[int, ...]
    intention_id: int
    tag_ids: tuple[int, ...]


@dataclass(frozen=True)
class LoopConfig:
    seed: int
    epochs: int
    batch_size: int
    patience: int
    learning_rate: float
    weight_decay: float
    step: TrainingStepConfig


@dataclass(frozen=True)
class EpochResult:
    epoch: int
    train_loss: float
    validation_loss: float


@dataclass(frozen=True)
class TrainingResult:
    model: nn.Module
    history: tuple[EpochResult, ...]
    best_epoch: int
    seed: int
    torch_version: str


def train_from_scratch(architecture: Literal["bigru", "bilstm", "transformer"],
                       model_config: ModelConfig, batch_config: BatchConfig,
                       config: LoopConfig, train: Sequence[LabeledExample],
                       validation: Sequence[ValidationExample]) -> TrainingResult:
    """Train one explicitly configured run, selecting only by validation loss.

    No examples, checkpoints or files are retained outside the returned model.
    A run does not constitute the five-seed experiment required by ML04.
    """
    if (type(config.seed) is not int or not 0 <= config.seed < 2**63 or
            type(config.epochs) is not int or config.epochs <= 0 or
            type(config.batch_size) is not int or not 0 < config.batch_size <= batch_config.max_batch_size or
            type(config.patience) is not int or config.patience <= 0 or
            not isfinite(config.learning_rate) or config.learning_rate <= 0 or
            not isfinite(config.weight_decay) or config.weight_decay < 0):
        raise ValueError("Invalid explicit training configuration")
    if (model_config.vocab_size, model_config.pad_id, model_config.intention_count, model_config.tag_count) != (
            batch_config.vocab_size, batch_config.pad_id, batch_config.intention_count, batch_config.tag_count):
        raise ValueError("Model and batch cardinalities must agree")
    if not train or not validation:
        raise ValueError("Nonempty train and validation partitions are required")
    if any(not isinstance(x, ValidationExample) or x.split != "validation" for x in validation):
        raise ValueError("Only explicitly designated validation examples are accepted")
    # Reuse the same strict token/label validation without exposing validation to train_step.
    validation_rows = [LabeledExample("train", x.token_ids, x.intention_id, x.tag_ids) for x in validation]
    train_rows = list(train)
    for rows in (train_rows, validation_rows):
        for start in range(0, len(rows), config.batch_size):
            collate_train(rows[start:start + config.batch_size], batch_config)

    # fork_rng restores the caller's CPU random state, including on failure.
    deterministic = torch.are_deterministic_algorithms_enabled()
    warn_only = torch.is_deterministic_algorithms_warn_only_enabled()
    with torch.random.fork_rng(devices=[]):
        try:
            torch.use_deterministic_algorithms(True)
            torch.random.default_generator.manual_seed(config.seed)
            model = create_model(architecture, model_config)
            optimizer = torch.optim.AdamW(model.parameters(), lr=config.learning_rate, weight_decay=config.weight_decay)
            generator = torch.Generator(device="cpu").manual_seed(config.seed)
            history = []
            best_loss = float("inf")
            best_epoch = 0
            best_state = None
            stale = 0
            for epoch in range(1, config.epochs + 1):
                model.train()
                order = torch.randperm(len(train_rows), generator=generator).tolist()
                train_total = 0.0
                for start in range(0, len(order), config.batch_size):
                    indices = order[start:start + config.batch_size]
                    batch = collate_train([train_rows[i] for i in indices], batch_config)
                    outcome = train_step(model, optimizer, batch, config.step)
                    train_total += outcome.loss.item() * len(indices)
                model.eval()
                intent_total = tag_total = token_count = 0
                with torch.no_grad():
                    for start in range(0, len(validation_rows), config.batch_size):
                        rows = validation_rows[start:start + config.batch_size]
                        batch = collate_train(rows, batch_config)
                        losses = multitask_cross_entropy(model(batch.token_ids, batch.token_mask), batch, config.step.loss)
                        intent_total += losses.intention.item() * len(rows)
                        supervised = batch.token_mask
                        rejection_id = config.step.loss.rejection_intent_id
                        if rejection_id is not None:
                            supervised = supervised & (batch.intention_ids != rejection_id).unsqueeze(1)
                        tokens = int(supervised.sum().item())
                        tag_total += losses.tags.item() * tokens
                        token_count += tokens
                val_loss = (config.step.loss.intention_weight * intent_total / len(validation_rows) +
                            config.step.loss.tag_weight * (tag_total / token_count if token_count else 0.0))
                if not isfinite(val_loss):
                    raise ValueError("Non-finite validation loss")
                history.append(EpochResult(epoch, train_total / len(train_rows), val_loss))
                if val_loss < best_loss:
                    best_loss, best_epoch, stale = val_loss, epoch, 0
                    best_state = {key: value.detach().clone() for key, value in model.state_dict().items()}
                else:
                    stale += 1
                    if stale >= config.patience:
                        break
            model.load_state_dict(best_state)
            model.eval()
            return TrainingResult(model, tuple(history), best_epoch, config.seed, str(torch.__version__))
        finally:
            torch.use_deterministic_algorithms(deterministic, warn_only=warn_only)
