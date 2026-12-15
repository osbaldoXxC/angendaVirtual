"""Bridge unapproved slot predictions to a non-executable backend draft.

The host must bind the original text and authenticate its acceptance policy.
This module verifies spans against supplied text but cannot establish provenance
or the trustworthiness of an arbitrary callback or normalized values.
"""
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from types import MappingProxyType

from .request_preparation import RequestPreparation, prepare_request
from .semantic_catalog import load_catalog
from .slot_inference import SlotCandidate, SlotMention
from .temporal_preparation import TemporalPreparation


@dataclass(frozen=True)
class SemanticDraft:
    intent: str
    mentions: tuple[SlotMention, ...]
    entities: Mapping[str, object]
    preparation: RequestPreparation


@dataclass(frozen=True)
class BridgeOutcome:
    status: str
    draft: SemanticDraft | None = None


def prepare_candidate(text: str, candidate: SlotCandidate, *,
                      accept: Callable[[str, SlotCandidate, Mapping[str, tuple[str, ...]]], bool],
                      ambiguous: bool, negated: bool, active_dialogue: bool,
                      recurring_target: bool, canonical: Mapping[str, tuple[str, ...]] | None = None,
                      multiple_slots: frozenset[str] = frozenset(),
                      temporal: TemporalPreparation | None = None) -> BridgeOutcome:
    """Validate candidate and ask an external policy before preparing a draft.

    Canonical values, if provided, are explicit per-mention inputs, never guessed.
    The policy must assess the exact text, candidate and canonical values, and
    independently establish provenance, confidence and whether normalization is
    appropriate. Multiple slots require explicit declaration. No permissions,
    proposals or actions are granted, created or executed by this function.
    """
    if not isinstance(candidate, SlotCandidate) or candidate.status == 'rejected':
        return BridgeOutcome('rejected')
    if (candidate.status != 'policy_required' or candidate.rejection_reason is not None
            or not isinstance(text, str) or not text.strip() or not callable(accept)
            or not isinstance(candidate.intent, str) or not candidate.intent.strip()
            or any(type(flag) is not bool for flag in (ambiguous, negated, active_dialogue, recurring_target))
            or not isinstance(candidate.entities, Mapping) or not isinstance(candidate.mentions, tuple)
            or not isinstance(multiple_slots, frozenset)):
        return BridgeOutcome('invalid')
    catalog = load_catalog()
    if candidate.intent not in catalog['intents']:
        return BridgeOutcome('invalid')
    grouped: dict[str, list[str]] = {}
    last_end = 0
    for mention in candidate.mentions:
        if (not isinstance(mention, SlotMention) or not isinstance(mention.slot, str)
                or mention.slot not in catalog['entities']
                or type(mention.start) is not int or type(mention.end) is not int
                or not 0 <= mention.start < mention.end <= len(text) or mention.start < last_end
                or not isinstance(mention.value, str) or not mention.value.strip()
                or text[mention.start:mention.end] != mention.value):
            return BridgeOutcome('invalid')
        last_end = mention.end
        grouped.setdefault(mention.slot, []).append(mention.value)
    raw = {slot: tuple(values) for slot, values in grouped.items()}
    if dict(candidate.entities) != raw or not multiple_slots.issubset(raw):
        return BridgeOutcome('invalid')
    if canonical is None:
        canonical = {}
    if not isinstance(canonical, Mapping) or any(slot not in raw for slot in canonical):
        return BridgeOutcome('invalid')
    normalized = {}
    for slot, values in canonical.items():
        if (not isinstance(values, tuple) or len(values) != len(raw[slot])
                or any(not isinstance(v, str) or not v.strip() for v in values)):
            return BridgeOutcome('invalid')
        normalized[slot] = tuple(values)
    try:
        if accept(text, candidate, MappingProxyType(normalized)) is not True:
            return BridgeOutcome('rejected')
    except Exception:
        return BridgeOutcome('rejected')
    if any(len(values) > 1 and slot not in multiple_slots for slot, values in raw.items()):
        return BridgeOutcome('clarification_required')
    entities = {slot: (values if slot in multiple_slots else values[0])
                for slot, values in ((slot, normalized.get(slot, values)) for slot, values in raw.items())}
    preparation = prepare_request(candidate.intent, entities, ambiguous=ambiguous, negated=negated,
                                  active_dialogue=active_dialogue, recurring_target=recurring_target,
                                  temporal=temporal)
    return BridgeOutcome('draft', SemanticDraft(candidate.intent, candidate.mentions,
                                                MappingProxyType(entities), preparation))
