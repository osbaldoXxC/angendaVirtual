"""Prepare a candidate split from consensus records supplied by an operator.

This adapter has no storage, authentication implementation, dataset source or
training entry point. External review evidence must be verified by a trusted
annotation system; a callback and a structural fingerprint are not proof.
"""
from dataclasses import dataclass
from hashlib import sha256
from types import MappingProxyType
from typing import Callable, Mapping, Sequence

from .grouped_split import ApprovedExample, SplitAssignments, SplitConfig, split_connected_groups
from .review_agreement import Span
from .review_consensus import ConsensusRecord, validate_consensus_record


@dataclass(frozen=True)
class ConsensusExample:
    text: str
    template_family: str
    speaker: str
    consensus: ConsensusRecord


@dataclass(frozen=True)
class CandidateAnnotation:
    example_id: str
    text: str
    intent: str
    spans: tuple[Span, ...]
    consensus_fingerprint: str


@dataclass(frozen=True)
class CandidateDataset:
    annotations: Mapping[str, CandidateAnnotation]
    split: SplitAssignments


def prepare_candidate_dataset(
    examples: Sequence[ConsensusExample],
    config: SplitConfig,
    *,
    verify_provenance: Callable[[ConsensusRecord, str], bool],
    frozen_holdout_ids: frozenset[str] | None = None,
) -> CandidateDataset:
    """Prepare splits without declaring the dataset approved or trainable.

    The host verifier must authenticate both reviewers, both independent review
    records, and ratifications, and decide whether the source is authorized.
    Rejection, exceptions and missing evidence fail the whole operation. This
    function cannot establish that an arbitrary caller supplied a trusted
    verifier, and no downstream training or model promotion is enabled here.
    """
    if not callable(verify_provenance) or not examples:
        raise ValueError("Examples and an external provenance verifier are required")
    candidates: dict[str, CandidateAnnotation] = {}
    grouped: list[ApprovedExample] = []
    for example in examples:
        if (not isinstance(example, ConsensusExample) or not isinstance(example.text, str) or not example.text
                or not isinstance(example.template_family, str) or not example.template_family.strip()
                or not isinstance(example.speaker, str) or not example.speaker.strip()):
            raise ValueError("Text and explicit group identities are required")
        record = example.consensus
        fingerprint = validate_consensus_record(record)
        if (len(example.text) != record.first.review.text_length
                or sha256(example.text.encode("utf-8")).hexdigest() != record.first.text_sha256):
            raise ValueError("Text no longer matches the reviewed version")
        if verify_provenance(record, fingerprint) is not True:
            raise ValueError("External provenance was not verified")
        example_id = record.first.review.example_id
        if example_id in candidates:
            raise ValueError("Duplicate example ID")
        candidates[example_id] = CandidateAnnotation(example_id, example.text, record.final_intent,
                                                       record.final_spans, fingerprint)
        grouped.append(ApprovedExample(example_id, example.text, example.template_family,
                                       example.speaker, fingerprint))
    split = split_connected_groups(grouped, config, frozen_holdout_ids=frozen_holdout_ids)
    return CandidateDataset(MappingProxyType(candidates), split)
