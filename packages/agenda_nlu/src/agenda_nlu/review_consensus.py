"""Review provenance and consensus records supplied by an annotation system.

Records here are immutable data, not proof of identity or human approval. No
training admission, persistence, or reviewer authentication is performed.
"""
from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
import json
from typing import Sequence

from .review_agreement import Agreement, Review, Span, compare_independent_reviews


@dataclass(frozen=True)
class ReviewRecord:
    review: Review
    text_sha256: str
    text_version: str
    guide_version: str
    recorded_at: datetime
    evidence_reference: str


@dataclass(frozen=True)
class Ratification:
    reviewer_id: str
    recorded_at: datetime
    evidence_reference: str


@dataclass(frozen=True)
class ConsensusRecord:
    first: ReviewRecord
    second: ReviewRecord
    final_intent: str
    final_spans: tuple[Span, ...]
    rationale: str
    discussion_reference: str
    version: str
    ratifications: tuple[Ratification, Ratification]


@dataclass(frozen=True)
class Disagreement:
    example_id: str
    intent_differs: bool
    first_only_spans: tuple[Span, ...]
    second_only_spans: tuple[Span, ...]


def _nonempty(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip()) and value == value.strip()


def _timestamp(value: object) -> bool:
    return isinstance(value, datetime) and value.tzinfo is not None and value.utcoffset() is not None


def _validate_pair(first: ReviewRecord, second: ReviewRecord) -> Agreement:
    if not isinstance(first, ReviewRecord) or not isinstance(second, ReviewRecord):
        raise ValueError("Two explicit review records are required")
    for record in (first, second):
        if (not _nonempty(record.text_version) or not _nonempty(record.guide_version)
                or not _nonempty(record.evidence_reference) or not _timestamp(record.recorded_at)
                or len(record.text_sha256) != 64 or any(c not in "0123456789abcdef" for c in record.text_sha256)):
            raise ValueError("Review provenance is incomplete")
    if (first.text_sha256 != second.text_sha256 or first.text_version != second.text_version
            or first.guide_version != second.guide_version):
        raise ValueError("Reviews must reference identical text and guide versions")
    return compare_independent_reviews([first.review], [second.review])


def disagreement(first: ReviewRecord, second: ReviewRecord) -> Disagreement:
    """Preserve exact independent differences; no consensus is inferred."""
    _validate_pair(first, second)
    left, right = set(first.review.spans), set(second.review.spans)
    return Disagreement(first.review.example_id, first.review.intent != second.review.intent,
                        tuple(sorted(left - right)), tuple(sorted(right - left)))


def validate_consensus_record(record: ConsensusRecord) -> str:
    """Validate structural provenance and return a stable fingerprint.

    Two references to independent authenticated human ratifications must be
    checked by the calling annotation system. A fingerprint is not proof of
    identity, consent, provenance, approval, or eligibility for training.
    """
    if not isinstance(record, ConsensusRecord):
        raise ValueError("An explicit consensus record is required")
    _validate_pair(record.first, record.second)
    if (not _nonempty(record.final_intent) or not isinstance(record.final_spans, tuple)
            or not _nonempty(record.rationale) or not _nonempty(record.discussion_reference)
            or not _nonempty(record.version) or not isinstance(record.ratifications, tuple)
            or len(record.ratifications) != 2):
        raise ValueError("Consensus and its provenance must be explicit")
    reviewers = {record.first.review.reviewer_id, record.second.review.reviewer_id}
    ratifiers: set[str] = set()
    for ratification in record.ratifications:
        if (not isinstance(ratification, Ratification) or not _nonempty(ratification.reviewer_id)
                or not _timestamp(ratification.recorded_at) or not _nonempty(ratification.evidence_reference)
                or ratification.recorded_at < max(record.first.recorded_at, record.second.recorded_at)):
            raise ValueError("Ratification provenance is incomplete")
        ratifiers.add(ratification.reviewer_id)
    if ratifiers != reviewers:
        raise ValueError("Both original reviewers must ratify")
    # Reuse structural span validation without declaring the synthetic review a
    # human review: it never leaves this function and is not added to a corpus.
    final = Review(record.first.review.example_id, record.first.review.reviewer_id,
                   record.first.review.text_length, record.final_intent, record.final_spans)
    peer = Review(final.example_id, record.second.review.reviewer_id,
                  final.text_length, record.second.review.intent, record.second.review.spans)
    compare_independent_reviews([final], [peer])

    def spans(values: Sequence[Span]) -> list[list[object]]:
        return [[span.start, span.end, span.label] for span in sorted(values)]

    def review(value: ReviewRecord) -> dict[str, object]:
        return {"example_id": value.review.example_id, "reviewer_id": value.review.reviewer_id,
                "text_length": value.review.text_length, "intent": value.review.intent,
                "spans": spans(value.review.spans), "text_sha256": value.text_sha256,
                "text_version": value.text_version, "guide_version": value.guide_version,
                "recorded_at": value.recorded_at.isoformat(), "evidence_reference": value.evidence_reference}

    payload = {"first": review(record.first), "second": review(record.second),
               "final_intent": record.final_intent, "final_spans": spans(record.final_spans),
               "rationale": record.rationale, "discussion_reference": record.discussion_reference,
               "version": record.version,
               "ratifications": sorted([{"reviewer_id": item.reviewer_id, "recorded_at": item.recorded_at.isoformat(),
                                          "evidence_reference": item.evidence_reference} for item in record.ratifications],
                                        key=lambda item: item["reviewer_id"])}
    return sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
