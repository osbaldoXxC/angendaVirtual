"""Preparation of bounded, independently reviewable NLU instructions.

This module checks supplied spans against the shared segmenter. A trusted
dialogue layer must independently assess segmentation, intent, authorization,
privacy and expiry. This module does not issue proposals or execute commands.
"""
from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from unicodedata import category

from .temporal_context import TemporalContext, begin_temporal_context
from .temporal_dialogue import TemporalScope, _valid_scope
from .temporal_preparation import TemporalInput

MAX_INSTRUCTIONS = 5
_QUOTE_MARKS = '"“”«»'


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
    # Allow surrounding punctuation on a single span while keeping title quotes.
    return all(char.isspace() or (category(char).startswith("P") and char not in _QUOTE_MARKS)
               for char in text)


def _matches_segmentation(text: str, spans: list[tuple[int, int]]) -> bool:
    # The preview module imports transcription_review, which also uses this validator.
    from .experimental_cli import _QUOTED_SEGMENT, _segments

    if len(spans) == 1:
        start, end = spans[0]
        if not _is_separator(text[:start]) or not _is_separator(text[end:]):
            return False
        phrase = text[start:end].strip(" \t\r\n;")
        return len(_segments(phrase) or ()) == 1

    # An unmatched quote may make an apparent connector part of an unfinished title.
    unquoted = _QUOTED_SEGMENT.sub("", text)
    return spans == _segments(text) and not any(mark in unquoted for mark in _QUOTE_MARKS)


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
    spans: list[tuple[int, int]] = []
    previous_end = 0
    for item in instructions:
        if (not isinstance(item, InstructionInput) or type(item.start) is not int or type(item.end) is not int
                or not 0 <= item.start < item.end <= len(text) or item.start < previous_end
                or item.operation not in ("QUERY", "MUTATION", "DIALOGUE", "UNKNOWN")
                or (item.temporal is not None and not isinstance(item.temporal, TemporalInput))):
            return BatchOutcome("invalid")
        spans.append((item.start, item.end))
        previous_end = item.end
    if not _matches_segmentation(text, spans) or any(item.operation == "UNKNOWN" for item in instructions):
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
