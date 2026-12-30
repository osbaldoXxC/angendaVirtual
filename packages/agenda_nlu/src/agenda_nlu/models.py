"""Candidate multitask encoders initialized from scratch, not trained models.

The caller supplies the vocabulary and label cardinalities, padding identity,
architecture dimensions and experiment configuration. No tokenizer, labels,
pretrained weights, dataset, optimizer or serving interface is supplied here.
"""

from dataclasses import dataclass
from typing import Literal, NamedTuple

import torch
from torch import Tensor, nn
from torch.nn.utils.rnn import pack_padded_sequence, pad_packed_sequence


@dataclass(frozen=True)
class ModelConfig:
    vocab_size: int
    pad_id: int
    intention_count: int
    tag_count: int
    embedding_size: int
    hidden_size: int
    layers: int
    dropout: float
    # Required only by Transformer; remains explicit instead of a model default.
    attention_heads: int | None = None
    feedforward_size: int | None = None
    max_positions: int | None = None


class ModelOutput(NamedTuple):
    intention_logits: Tensor  # [batch, intention_count]
    tag_logits: Tensor  # [batch, sequence, tag_count]; padding is zeroed
    token_mask: Tensor  # [batch, sequence], True denotes a valid token


def _validate_config(config: ModelConfig) -> None:
    values = (config.vocab_size, config.intention_count, config.tag_count,
              config.embedding_size, config.hidden_size, config.layers)
    if any(type(value) is not int or value <= 0 for value in values):
        raise ValueError("Model dimensions must be positive integers")
    if type(config.pad_id) is not int or not 0 <= config.pad_id < config.vocab_size:
        raise ValueError("Padding ID must belong to the vocabulary")
    if not 0 <= config.dropout < 1:
        raise ValueError("Dropout must be in [0, 1)")


def _validate_inputs(token_ids: Tensor, token_mask: Tensor, config: ModelConfig) -> Tensor:
    if token_ids.ndim != 2 or token_mask.shape != token_ids.shape:
        raise ValueError("Token IDs and mask must have shape [batch, sequence]")
    if token_ids.dtype != torch.long or token_mask.dtype != torch.bool:
        raise ValueError("Token IDs must be int64 and mask must be boolean")
    if token_ids.device != token_mask.device or token_ids.shape[0] == 0 or token_ids.shape[1] == 0:
        raise ValueError("Token IDs and mask require a nonempty batch on the same device")
    if torch.any(token_ids < 0) or torch.any(token_ids >= config.vocab_size):
        raise ValueError("Token ID outside vocabulary")
    lengths = token_mask.sum(dim=1)
    if torch.any(lengths == 0):
        raise ValueError("Empty sequences are not supported")
    # RNN packing and comparison use the same right-padding convention.
    positions = torch.arange(token_ids.shape[1], device=token_ids.device).unsqueeze(0)
    if not torch.equal(token_mask, positions < lengths.unsqueeze(1)):
        raise ValueError("Valid tokens must precede padding")
    if torch.any((token_ids == config.pad_id) != ~token_mask):
        raise ValueError("Padding IDs and mask must agree")
    return lengths


class _MultitaskBase(nn.Module):
    def __init__(self, config: ModelConfig, representation_size: int) -> None:
        super().__init__()
        _validate_config(config)
        self.config = config
        self.embedding = nn.Embedding(config.vocab_size, config.embedding_size, padding_idx=config.pad_id)
        self.dropout = nn.Dropout(config.dropout)
        self.intent_head = nn.Linear(representation_size, config.intention_count)
        self.tag_head = nn.Linear(representation_size, config.tag_count)

    def _output(self, encoded: Tensor, mask: Tensor) -> ModelOutput:
        encoded = self.dropout(encoded)
        weights = mask.unsqueeze(-1).to(encoded.dtype)
        pooled = (encoded * weights).sum(dim=1) / weights.sum(dim=1)
        tags = self.tag_head(encoded).masked_fill(~mask.unsqueeze(-1), 0)
        return ModelOutput(self.intent_head(pooled), tags, mask)


class RecurrentMultitask(_MultitaskBase):
    """Bidirectional GRU or LSTM with packed right-padded sequences."""

    def __init__(self, config: ModelConfig, cell: Literal["gru", "lstm"]) -> None:
        super().__init__(config, config.hidden_size * 2)
        if cell not in ("gru", "lstm"):
            raise ValueError("Unsupported recurrent architecture")
        recurrent = nn.GRU if cell == "gru" else nn.LSTM
        self.encoder = recurrent(config.embedding_size, config.hidden_size,
                                 num_layers=config.layers, batch_first=True,
                                 bidirectional=True,
                                 dropout=config.dropout if config.layers > 1 else 0.0)

    def forward(self, token_ids: Tensor, token_mask: Tensor) -> ModelOutput:
        lengths = _validate_inputs(token_ids, token_mask, self.config)
        embeddings = self.dropout(self.embedding(token_ids))
        packed = pack_padded_sequence(embeddings, lengths.cpu(), batch_first=True, enforce_sorted=False)
        encoded, _ = self.encoder(packed)
        encoded, _ = pad_packed_sequence(encoded, batch_first=True, total_length=token_ids.shape[1])
        return self._output(encoded, token_mask)


class TransformerMultitask(_MultitaskBase):
    """Transformer encoder with learned positional embeddings, initialized from scratch."""

    def __init__(self, config: ModelConfig) -> None:
        super().__init__(config, config.embedding_size)
        if (type(config.attention_heads) is not int or config.attention_heads <= 0 or
                config.embedding_size % config.attention_heads != 0 or
                type(config.feedforward_size) is not int or config.feedforward_size <= 0 or
                type(config.max_positions) is not int or config.max_positions <= 0):
            raise ValueError("Transformer dimensions must be explicitly configured")
        self.positions = nn.Embedding(config.max_positions, config.embedding_size)
        layer = nn.TransformerEncoderLayer(d_model=config.embedding_size, nhead=config.attention_heads,
                                           dim_feedforward=config.feedforward_size, dropout=config.dropout,
                                           batch_first=True)
        self.encoder = nn.TransformerEncoder(layer, num_layers=config.layers)
        # TransformerEncoder clones the same layer; independently initialize each clone.
        for encoder_layer in self.encoder.layers:
            for name, parameter in encoder_layer.named_parameters():
                if parameter.ndim > 1:
                    nn.init.xavier_uniform_(parameter)
                elif name.endswith("weight"):
                    nn.init.ones_(parameter)
                else:
                    nn.init.zeros_(parameter)

    def forward(self, token_ids: Tensor, token_mask: Tensor) -> ModelOutput:
        _validate_inputs(token_ids, token_mask, self.config)
        if token_ids.shape[1] > self.positions.num_embeddings:
            raise ValueError("Sequence exceeds configured position capacity")
        position_ids = torch.arange(token_ids.shape[1], device=token_ids.device).unsqueeze(0)
        embedded = self.dropout(self.embedding(token_ids) + self.positions(position_ids))
        encoded = self.encoder(embedded, src_key_padding_mask=~token_mask)
        return self._output(encoded, token_mask)


def create_model(architecture: Literal["bigru", "bilstm", "transformer"], config: ModelConfig) -> nn.Module:
    """Construct a candidate with new random parameters; never loads external weights."""
    if architecture == "bigru":
        return RecurrentMultitask(config, "gru")
    if architecture == "bilstm":
        return RecurrentMultitask(config, "lstm")
    if architecture == "transformer":
        return TransformerMultitask(config)
    raise ValueError("Unsupported model architecture")
