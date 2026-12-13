"""Convert local model inference to unapproved semantic slot candidates.

Catalogs and any acceptance policy must be externally authenticated. This
adapter does not execute actions, calibrate scores, or authorize a proposal.
"""
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from types import MappingProxyType
from typing import Literal

from .inference import InvalidBioPrediction, infer_batch
from .models import RecurrentMultitask, TransformerMultitask
from .tokenizers import FrozenTokenizer


@dataclass(frozen=True)
class SlotMention:
    slot: str
    value: str
    start: int
    end: int


@dataclass(frozen=True)
class SlotCandidate:
    # "policy_required" never means accepted or authorized.
    status: Literal["policy_required", "rejected"]
    intent: str | None
    entities: Mapping[str, tuple[str, ...]]
    mentions: tuple[SlotMention, ...]
    rejection_reason: str | None


def infer_slot_candidates(model: RecurrentMultitask | TransformerMultitask, tokenizer: FrozenTokenizer,
                          texts: Sequence[str], intent_ids: Mapping[str, int], tag_ids: Mapping[str, int],
                          entity_to_slot: Mapping[str, str], *, max_batch_size: int,
                          max_sequence_length: int) -> tuple[SlotCandidate, ...]:
    """Generate candidates; preserve raw mentions, multiplicity, and offsets.

    The supplied entity-to-slot map explicitly binds BIO entity names to the
    external semantic inventory. Rejected BIO sequences and unmapped entities
    never produce a partial candidate. All other inference errors propagate.
    """
    if (not isinstance(intent_ids, Mapping) or not intent_ids or
            any(not isinstance(label, str) or not label or label != label.strip() or type(index) is not int
                for label, index in intent_ids.items()) or
            len(intent_ids) != model.config.intention_count or set(intent_ids.values()) != set(range(len(intent_ids)))):
        raise ValueError("A complete contiguous intent catalog is required")
    if (not isinstance(entity_to_slot, Mapping) or
            any(not isinstance(key, str) or not key or key != key.strip() or
                not isinstance(value, str) or not value or value != value.strip()
                for key, value in entity_to_slot.items())):
        raise ValueError("An explicit entity-to-slot mapping is required")
    if (isinstance(texts, (str, bytes)) or not isinstance(texts, Sequence) or not texts or
            type(max_batch_size) is not int or max_batch_size <= 0 or len(texts) > max_batch_size):
        raise ValueError("A nonempty bounded batch is required")
    inverse_intents = {index: label for label, index in intent_ids.items()}
    outcomes: list[SlotCandidate | None] = [None] * len(texts)

    def reject(index: int, reason: str) -> None:
        outcomes[index] = SlotCandidate("rejected", None, MappingProxyType({}), (), reason)

    def process(indices: list[int]) -> None:
        try:
            results = infer_batch(model, tokenizer, [texts[index] for index in indices], tag_ids,
                                  max_batch_size=max_batch_size, max_sequence_length=max_sequence_length)
        except InvalidBioPrediction:
            if len(indices) == 1:
                reject(indices[0], "invalid_bio")
                return
            middle = len(indices) // 2
            process(indices[:middle])
            process(indices[middle:])
            return
        for index, result in zip(indices, results):
            if any(span.entity_type not in entity_to_slot for span in result.spans):
                reject(index, "unmapped_entity")
                continue
            mentions = tuple(SlotMention(entity_to_slot[span.entity_type], texts[index][span.start:span.end],
                                         span.start, span.end) for span in result.spans)
            grouped: dict[str, list[str]] = {}
            for mention in mentions:
                grouped.setdefault(mention.slot, []).append(mention.value)
            entities = MappingProxyType({slot: tuple(values) for slot, values in grouped.items()})
            intent = inverse_intents[int(result.intention_logits.argmax().item())]
            outcomes[index] = SlotCandidate("policy_required", intent, entities, mentions, None)

    process(list(range(len(texts))))
    return tuple(outcomes)
