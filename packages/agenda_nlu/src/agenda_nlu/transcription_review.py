"""Ephemeral transcription review and version-bound instruction preparation.

No audio, transport, model, authorization, confirmation or persistence is
provided here. A trusted host must authenticate the scope, keep this object in
protected memory, discard it on scope loss, and independently bind model output
to the exact transcript revision. Uncertainty thresholds remain unselected.
"""
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from .instruction_batch import BatchOutcome, InstructionBatch, InstructionInput, prepare_instruction_batch
from .temporal_dialogue import TemporalScope, _valid_scope


@dataclass(frozen=True)
class TranscriptReview:
    scope: TemporalScope
    revision: int
    text: str
    # None means no current uncertainty assessment; () means assessed and clear.
    unresolved: tuple[str, ...] | None = None


@dataclass(frozen=True)
class ReviewedInstructionBatch:
    # The text is intentionally not copied into a prepared batch.
    transcript_revision: int
    batch: InstructionBatch


@dataclass(frozen=True)
class ReviewOutcome:
    status: Literal["ready", "review_required", "prepared", "split_required", "stale", "invalid", "unavailable"]
    review: TranscriptReview | None = None
    prepared: ReviewedInstructionBatch | None = None


def _valid_text(value: object) -> bool:
    # No product length limit is invented here; the transport must enforce its
    # separately approved limits without silently truncating the transcript.
    return isinstance(value, str) and bool(value.strip())


def _current(review: object, scope: object, revision: object) -> bool:
    return (isinstance(review, TranscriptReview) and _valid_scope(scope)
            and review.scope == scope and type(revision) is int
            and revision > 0 and review.revision == revision)


def begin_transcript_review(scope: TemporalScope, transcript: str) -> ReviewOutcome:
    """Create a candidate with uncertainty unassessed, without retaining audio."""
    if not _valid_scope(scope) or not _valid_text(transcript):
        return ReviewOutcome("invalid")
    return ReviewOutcome("review_required", TranscriptReview(scope, 1, transcript))


def edit_transcript(review: TranscriptReview, scope: TemporalScope, revision: int, text: str) -> ReviewOutcome:
    """Replace text only for the exact current scope/revision.

    Any actual edit invalidates prior uncertainty assessment and interpretation.
    Even a visually similar string is not normalized or silently substituted.
    """
    if not _current(review, scope, revision):
        return ReviewOutcome("stale")
    if not _valid_text(text):
        return ReviewOutcome("invalid")
    if text == review.text:
        return ReviewOutcome("ready" if review.unresolved == () else "review_required", review)
    return ReviewOutcome("review_required", TranscriptReview(scope, revision + 1, text))


def record_uncertainty_assessment(review: TranscriptReview, scope: TemporalScope, revision: int,
                                  unresolved: tuple[str, ...]) -> ReviewOutcome:
    """Record an externally performed assessment of this exact revision.

    The host must determine relevant uncertainties from an authorized process;
    missing thresholds or unsupported confidence must not be represented as a
    clear assessment. No criteria or confidence threshold are chosen here.
    """
    if not _current(review, scope, revision):
        return ReviewOutcome("stale")
    if (not isinstance(unresolved, tuple) or any(not isinstance(item, str) or not item.strip()
            or item != item.strip() for item in unresolved) or len(set(unresolved)) != len(unresolved)):
        return ReviewOutcome("invalid")
    updated = TranscriptReview(scope, revision, review.text, unresolved)
    return ReviewOutcome("ready" if not unresolved else "review_required", updated)


def prepare_reviewed_instructions(review: TranscriptReview, scope: TemporalScope, revision: int,
                                  instructions: tuple[InstructionInput, ...], now: datetime,
                                  *, segmentation_unambiguous: bool) -> ReviewOutcome:
    """Prepare only from a clear, current transcript and fresh extracted fields.

    The caller must bind the supplied extraction to this exact revision and
    recheck session, permissions and scope. Each mutation remains an independent
    proposal requiring confirmation; nothing here creates or approves one.
    """
    if not _current(review, scope, revision):
        return ReviewOutcome("stale")
    if review.unresolved != ():
        return ReviewOutcome("review_required", review)
    result: BatchOutcome = prepare_instruction_batch(review.text, scope, instructions, now,
                                                       segmentation_unambiguous=segmentation_unambiguous)
    if result.batch is None:
        status = "review_required" if result.status == "clarification_required" else result.status
        return ReviewOutcome(status, review)
    if result.status != "prepared":
        return ReviewOutcome("review_required", review)
    return ReviewOutcome("prepared", review, ReviewedInstructionBatch(revision, result.batch))
