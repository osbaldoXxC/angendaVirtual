"""Adjudication bridge. Structural checks do not authenticate human reviewers."""
from dataclasses import dataclass
from datetime import datetime
import json
from types import MappingProxyType
from typing import Callable, Mapping

from .candidate_dataset import CandidateAnnotation, CandidateDataset, ConsensusExample, prepare_candidate_dataset
from .grouped_split import SplitConfig
from .pilot import FLAGS, _name, annotate, compare, digest
from .pilot_cli import guide_version
from .review_consensus import ConsensusRecord, Ratification, validate_consensus_record


@dataclass(frozen=True)
class AdjudicatedCorpus:
    dataset: CandidateDataset
    actions: Mapping[str, tuple[str, ...]]
    flags: Mapping[str, tuple[str, ...]]
    # These rows must not be flattened to one supervised operation.
    needs_separate_evaluation: frozenset[str]


def prepare_adjudicated(rows, catalog, left, right, decisions, config: SplitConfig, *,
                        verify_evidence: Callable[[ConsensusRecord, str], bool],
                        frozen_holdout_ids: frozenset[str] | None = None) -> AdjudicatedCorpus:
    """Keep every candidate, including corrections, negatives and repeated instructions.

    verify_evidence must independently authenticate both reviews, the ratified
    decision (including flags and groups), and authorization for this version.
    Its second parameter is the fingerprint of that complete evidence bundle.
    """
    if not callable(verify_evidence):
        raise ValueError("An external evidence verifier is required")
    compare(left, right)
    if rows.keys() != left[0].keys():
        raise ValueError("Incomplete independent annotation coverage")
    version = guide_version(catalog)
    examples, fingerprints, actions, flags = [], {}, {}, {}
    special = set()
    for decision in decisions:
        key = decision["id"]
        if key not in rows or key in actions:
            raise ValueError("Invalid or repeated adjudication")
        text = rows[key]["text"]
        intents, cases = decision["intents"], decision["flags"]
        if (not isinstance(intents, list) or not intents
                or any(not _name(i) or i not in catalog["intents"] for i in intents)
                or not isinstance(cases, list) or any(f not in FLAGS for f in cases)
                or len(set(cases)) != len(cases) or ("multiple" in cases) != (len(intents) > 1)
                or not _name(decision["template_family"]) or not _name(decision["speaker"])):
            raise ValueError("Invalid adjudicated labels or grouping")
        if cases or len(intents) != 1 or "OUT_OF_SCOPE" in intents:
            special.add(key)
        spans, _ = annotate(text, decision["entities"], catalog)
        ratifications = tuple(Ratification(r["reviewer_id"], datetime.fromisoformat(r["recorded_at"]),
                                           r["evidence_reference"]) for r in decision["ratifications"])
        intent = intents[0] if len(intents) == 1 else json.dumps(intents, separators=(",", ":"))
        record = ConsensusRecord(left[0][key], right[0][key], intent, spans, decision["rationale"],
                                 decision["discussion_reference"], decision["version"], ratifications)
        if record.first.guide_version != version or record.first.text_sha256 != digest(text.encode()):
            raise ValueError("Changed source")
        payload = dict(consensus=validate_consensus_record(record), decision=decision,
                       independent_flags=[left[1][key]["flags"], right[1][key]["flags"]])
        fingerprints[key] = digest(json.dumps(payload, sort_keys=True, ensure_ascii=False,
                                               separators=(",", ":")).encode())
        actions[key], flags[key] = tuple(intents), tuple(sorted(cases))
        examples.append(ConsensusExample(text, decision["template_family"], decision["speaker"], record))
    if actions.keys() != rows.keys():
        raise ValueError("Missing adjudication")
    dataset = prepare_candidate_dataset(
        examples, config, frozen_holdout_ids=frozen_holdout_ids,
        verify_provenance=lambda record, _: verify_evidence(record, fingerprints[record.first.review.example_id]))
    annotations = {k: CandidateAnnotation(k, row.text, row.intent, row.spans, fingerprints[k])
                   for k, row in dataset.annotations.items()}
    return AdjudicatedCorpus(CandidateDataset(MappingProxyType(annotations), dataset.split),
                             MappingProxyType(actions), MappingProxyType(flags), frozenset(special))
