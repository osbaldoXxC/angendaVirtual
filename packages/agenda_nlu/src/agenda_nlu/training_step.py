"""Single explicit PyTorch training step; no data acquisition or execution loop."""

from dataclasses import dataclass
from math import isfinite
from typing import NamedTuple

import torch
from torch import Tensor, nn
from torch.optim import Optimizer

from .models import ModelOutput
from .training_components import LossConfig, TrainingBatch, multitask_cross_entropy


@dataclass(frozen=True)
class TrainingStepConfig:
    loss: LossConfig
    max_gradient_norm: float
    zero_grad_set_to_none: bool


class TrainingStepOutput(NamedTuple):
    loss: Tensor
    intention_loss: Tensor
    tag_loss: Tensor
    gradient_norm: Tensor


def train_step(model: nn.Module, optimizer: Optimizer, batch: TrainingBatch,
               config: TrainingStepConfig) -> TrainingStepOutput:
    """Apply one optimizer step to a caller-supplied train batch.

    The caller chooses and constructs the optimizer, weights, clipping limit,
    model/device and approved corpus. There is no evaluation or persistence.
    Non-finite loss or gradient aborts before optimizer.step().
    """
    if not isinstance(model, nn.Module) or not isinstance(optimizer, Optimizer):
        raise TypeError("A model and optimizer are required")
    if not isinstance(batch, TrainingBatch) or not isinstance(config, TrainingStepConfig):
        raise TypeError("An explicit batch and configuration are required")
    if not model.training:
        raise ValueError("The caller must explicitly put the model in training mode")
    if (not isfinite(config.max_gradient_norm) or config.max_gradient_norm <= 0 or
            type(config.zero_grad_set_to_none) is not bool):
        raise ValueError("A positive finite gradient limit and zeroing policy are required")
    parameters = [parameter for parameter in model.parameters() if parameter.requires_grad]
    if not parameters:
        raise ValueError("Model has no trainable parameters")
    model_parameters = {id(parameter) for parameter in parameters}
    optimizer_parameters = [parameter for group in optimizer.param_groups for parameter in group["params"]]
    if len(optimizer_parameters) != len(model_parameters) or {id(parameter) for parameter in optimizer_parameters} != model_parameters:
        raise ValueError("Optimizer must own exactly the trainable model parameters")
    rejection_only = (config.loss.rejection_intent_id is not None and
                      bool((batch.intention_ids==config.loss.rejection_intent_id).all()))
    optimizer.zero_grad(set_to_none=config.zero_grad_set_to_none or rejection_only)
    try:
        output = model(batch.token_ids, batch.token_mask)
        if not isinstance(output, ModelOutput):
            raise TypeError("Model output does not match the multitask contract")
        losses = multitask_cross_entropy(output, batch, config.loss)
        if not bool(torch.isfinite(losses.total).item()):
            raise ValueError("Non-finite training loss")
        losses.total.backward()
        norm = nn.utils.clip_grad_norm_(parameters, config.max_gradient_norm, error_if_nonfinite=True)
        if not rejection_only or config.loss.intention_weight>0:
            optimizer.step()
        return TrainingStepOutput(losses.total.detach(), losses.intention.detach(), losses.tags.detach(), norm.detach())
    except BaseException:
        optimizer.zero_grad(set_to_none=config.zero_grad_set_to_none)
        raise
