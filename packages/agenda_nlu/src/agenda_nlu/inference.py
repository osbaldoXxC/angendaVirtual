"""In-memory, local batch inference for AgendaNLU multitask models.

This primitive returns raw logits and BIO spans, never thresholds or actions.
The caller supplies the matching tokenizer and label catalog; cardinality checks
alone cannot establish their provenance or semantic compatibility.
"""
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

import torch
from torch import Tensor

from .bio_alignment import EntitySpan, bio_ids_to_spans
from .models import ModelOutput, RecurrentMultitask, TransformerMultitask
from .tokenizers import FrozenTokenizer


class InvalidBioPrediction(ValueError):
    """The model predicted an invalid BIO sequence for at least one input."""


@dataclass(frozen=True)
class InferenceResult:
    intention_logits: Tensor
    tag_logits: Tensor  # valid tokens only, in tokenizer order
    spans: tuple[EntitySpan, ...]


def infer_batch(model: RecurrentMultitask | TransformerMultitask, tokenizer: FrozenTokenizer,
                texts: Sequence[str], tag_ids: Mapping[str, int], *,
                max_batch_size: int, max_sequence_length: int) -> tuple[InferenceResult, ...]:
    """Infer one CPU batch; fail the whole batch on invalid inputs or BIO output.

    Offsets are Python Unicode code-point indices in each original text. The
    function temporarily uses evaluation mode and restores each module's mode.
    Concurrent use or mutation of the same model is not supported.
    """
    if not isinstance(model, (RecurrentMultitask, TransformerMultitask)) or not isinstance(tokenizer, FrozenTokenizer):
        raise TypeError("An in-memory AgendaNLU model and frozen tokenizer are required")
    if (type(max_batch_size) is not int or max_batch_size <= 0 or
            type(max_sequence_length) is not int or max_sequence_length <= 0 or
            isinstance(texts, (str, bytes)) or not isinstance(texts, Sequence) or
            not texts or len(texts) > max_batch_size):
        raise ValueError("Explicit positive bounds and a nonempty bounded batch are required")
    if (not isinstance(tag_ids, Mapping) or "O" not in tag_ids or
            any(not isinstance(label, str) or type(index) is not int or
                (label != "O" and (len(label) < 3 or label[:2] not in ("B-", "I-") or
                                   not label[2:].strip() or label[2:] != label[2:].strip()))
                for label, index in tag_ids.items()) or
            set(tag_ids.values()) != set(range(model.config.tag_count)) or len(tag_ids) != model.config.tag_count):
        raise ValueError("A complete contiguous BIO label catalog is required")
    if (model.config.vocab_size != len(tokenizer.vocabulary) or model.config.pad_id != tokenizer.pad_id or
            any(parameter.device.type != "cpu" for parameter in model.parameters())):
        raise ValueError("Model and tokenizer must agree and the model must be on CPU")
    tokens = []
    for text in texts:
        if not isinstance(text, str):
            raise ValueError("Each input must be text")
        encoded = tokenizer.encode(text)
        if not encoded or len(encoded) > max_sequence_length:
            raise ValueError("Each tokenized input must fit the sequence limit")
        tokens.append(encoded)
    width = max(map(len, tokens))
    token_ids = torch.full((len(tokens), width), tokenizer.pad_id, dtype=torch.long)
    mask = torch.zeros((len(tokens), width), dtype=torch.bool)
    for index, encoded in enumerate(tokens):
        token_ids[index, :len(encoded)] = torch.tensor([token.token_id for token in encoded], dtype=torch.long)
        mask[index, :len(encoded)] = True
    modes = [(module, module.training) for module in model.modules()]
    try:
        model.eval()
        with torch.inference_mode():
            output = model(token_ids, mask)
        if (not isinstance(output, ModelOutput) or output.intention_logits.shape != (len(tokens), model.config.intention_count) or
                output.tag_logits.shape != (len(tokens), width, model.config.tag_count) or
                not torch.equal(output.token_mask, mask) or
                not torch.isfinite(output.intention_logits).all().item() or
                not torch.isfinite(output.tag_logits).all().item()):
            raise ValueError("Invalid or non-finite model output")
        results = []
        for index, encoded in enumerate(tokens):
            logits = output.tag_logits[index, :len(encoded)].detach().clone()
            predicted = logits.argmax(dim=-1).tolist()
            try:
                spans = bio_ids_to_spans(texts[index], encoded, predicted, tag_ids)
            except ValueError as error:
                raise InvalidBioPrediction("Invalid predicted BIO sequence") from error
            results.append(InferenceResult(output.intention_logits[index].detach().clone(), logits, spans))
        return tuple(results)
    finally:
        for module, training in modes:
            module.training = training
