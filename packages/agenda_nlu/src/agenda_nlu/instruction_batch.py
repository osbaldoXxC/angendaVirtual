"""Preparation of bounded, independently reviewable NLU instructions.

This module does not segment text, classify intents, authenticate scopes, issue
proposals, confirm actions or execute commands. A trusted dialogue layer must
independently assess segmentation, intent, authorization, privacy and expiry.
"""
from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from unicodedata import category

from .temporal_context import TemporalContext, begin_temporal_context
from .temporal_dialogue import TemporalScope, _valid_scope
from .temporal_preparation import TemporalInput

MAX_INSTRUCTIONS = 5


@dataclass(frozen=True)
class InstructionInput:
    """Python Unicode-code-point offsets in the original unmodified message.

    Classification and temporal fields must come from the caller; they are
    candidate data, not proof of intent or authority. No spans are inferred.
    """
    start: int
    end: int
    operation: Literal["QUERY", "MUTATION", "DIALOGUE", "UNKNOWN"]
    temporal: TemporalInput | None = None


@dataclass(frozen=True)
class PreparedInstruction:
    ordinal: int
    start: int
    end: int
    operation: Literal["QUERY", "MUTATION", "DIALOGUE"]
    temporal_context: TemporalContext | None
    temporal_status: Literal["not_provided", "ready", "clarification_required"]


@dataclass(frozen=True)
class InstructionBatch:
    scope: TemporalScope
    # Text is deliberately not retained. Offsets refer to the caller's message.
    instructions: tuple[PreparedInstruction, ...]


@dataclass(frozen=True)
class BatchOutcome:
    status: Literal["prepared", "clarification_required", "split_required", "invalid", "unavailable"]
    batch: InstructionBatch | None = None


def _is_separator(text: str) -> bool:
    # Do not silently drop words, digits, symbols, emoji or combining marks.
    # Punctuation and whitespace between spans are permitted as separators.
    return all(char.isspace() or category(char).startswith("P") for char in text)


def prepare_instruction_batch(
    text: str,
    scope: TemporalScope,
    instructions: tuple[InstructionInput, ...],
    now: datetime,
    *,
    segmentation_unambiguous: bool,
) -> BatchOutcome:
    """Validate all candidate instructions before returning any preparation.

    More than five instructions or unresolved segmentation requires the user to
    split/clarify the command; no prefix is returned. Unclassified operations
    also require clarification. Mutations remain independent candidates and
    require their own five-minute server proposal and explicit confirmation;
    approvals additionally need the owner's separate OTP. Nothing here grants
    access, verifies an intent catalog, or starts a model.
    """
    if not _valid_scope(scope) or not isinstance(now, datetime) or now.tzinfo is None:
        return BatchOutcome("invalid")
    try:
        if now.utcoffset() is None:
            return BatchOutcome("invalid")
    except (ValueError, OverflowError):
        return BatchOutcome("invalid")
    if not isinstance(text, str) or not text.strip() or not isinstance(instructions, tuple):
        return BatchOutcome("invalid")
    if type(segmentation_unambiguous) is not bool:
        return BatchOutcome("invalid")
    if len(instructions) > MAX_INSTRUCTIONS:
        return BatchOutcome("split_required")
    if not instructions or not segmentation_unambiguous:
        return BatchOutcome("clarification_required")
    previous_end = 0
    for item in instructions:
        if (not isinstance(item, InstructionInput) or type(item.start) is not int or type(item.end) is not int
                or not 0 <= item.start < item.end <= len(text) or item.start < previous_end
                or item.operation not in ("QUERY", "MUTATION", "DIALOGUE", "UNKNOWN")
                or (item.temporal is not None and not isinstance(item.temporal, TemporalInput))):
            return BatchOutcome("invalid")
        if not _is_separator(text[previous_end:item.start]) or not text[item.start:item.end].strip():
            return BatchOutcome("clarification_required")
        previous_end = item.end
    if not _is_separator(text[previous_end:]) or any(item.operation == "UNKNOWN" for item in instructions):
        return BatchOutcome("clarification_required")

    prepared: list[PreparedInstruction] = []
    for index, item in enumerate(instructions):
        context = None
        temporal_status: Literal["not_provided", "ready", "clarification_required"] = "not_provided"
        if item.temporal is not None:
            outcome = begin_temporal_context(scope, item.temporal, now)
            if outcome.context is None:
                return BatchOutcome("unavailable" if outcome.status == "unavailable" else "invalid")
            context = outcome.context
            temporal_status = "clarification_required" if outcome.status == "clarification_required" else "ready"
        # UNKNOWN is eliminated above; caller still must verify classification.
        prepared.append(PreparedInstruction(index, item.start, item.end, item.operation, context, temporal_status))
    status = "clarification_required" if any(item.temporal_status == "clarification_required" for item in prepared) else "prepared"
    return BatchOutcome(status, InstructionBatch(scope, tuple(prepared)))
