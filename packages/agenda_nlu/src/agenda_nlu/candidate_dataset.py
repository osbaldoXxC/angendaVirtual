"""Candidate datasets prepared from complete, owner-approved annotation batches."""
from dataclasses import dataclass
from typing import Mapping

from .grouped_split import SplitAssignments
from .review_agreement import Span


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


def prepare_candidate_dataset(paths, batches, catalog, groups, config, *, frozen_holdout_ids=None):
    """Verify the signed owner files, then keep all cases and connected groups together.

    Group identities come from the experiment host, never from predictions.
    The experiment release gate separately binds the final group and split manifest.
    """
    from .owner_approval import load_approved_batches, owner_key
    from .pilot_consensus import prepare_reviewed

    _, review = load_approved_batches(paths, batches, catalog, owner_key())
    rows = {key: row for batch in batches for key, row in batch.items()}
    authenticated = dict(review[0])
    return prepare_reviewed(rows, catalog, review, groups, config,
                            verify_evidence=lambda record, _: authenticated.get(record.review.example_id) == record,
                            frozen_holdout_ids=frozen_holdout_ids)
