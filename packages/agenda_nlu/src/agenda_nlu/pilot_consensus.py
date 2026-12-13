"""Use prepare_reviewed for ML02. prepare_adjudicated reads legacy paired evidence only."""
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


def prepare_reviewed(rows, catalog, review, groups, config: SplitConfig, *,
                     verify_evidence, frozen_holdout_ids: frozenset[str] | None = None) -> AdjudicatedCorpus:
    """Prepare a corpus from one authenticated review, without consensus.

    The host must authenticate the reviewer and the complete fingerprint,
    including flags, group identities and source. This is not authorization
    to train or proof that the supplied verifier is trustworthy.
    """
    from .grouped_split import ApprovedExample, split_connected_groups
    from .review_consensus import ReviewRecord

    if not callable(verify_evidence) or not isinstance(rows, Mapping) or not rows or not isinstance(groups, Mapping):
        raise ValueError('Review, groups and external verifier are required')
    if not isinstance(review, tuple) or len(review) != 2 or any(not isinstance(part, Mapping) for part in review):
        raise ValueError('Expected one read_review result')
    records, metadata = review
    if rows.keys() != records.keys() or rows.keys() != metadata.keys() or rows.keys() != groups.keys():
        raise ValueError('Incomplete review or group coverage')
    version = guide_version(catalog)
    reviewer_ids, examples, annotations, actions, flags, special = set(), [], {}, {}, {}, set()
    for key, row in rows.items():
        record, meta, group = records[key], metadata[key], groups[key]
        if (not _name(key) or not isinstance(row, Mapping) or not _name(row.get('text'))
                or not isinstance(record, ReviewRecord) or not isinstance(meta, Mapping)
                or not isinstance(group, Mapping) or set(group) != {'template_family', 'speaker'}
                or not _name(group['template_family']) or not _name(group['speaker'])):
            raise ValueError('Invalid source or grouping')
        text, item = row['text'], record.review
        if (item.example_id != key or item.reviewer_id != 'titular' or item.text_length != len(text)
                or record.text_sha256 != digest(text.encode('utf-8')) or record.text_version != 'sha256'
                or record.guide_version != version or not _name(record.evidence_reference)
                or not isinstance(record.recorded_at, datetime) or record.recorded_at.tzinfo is None
                or record.recorded_at.utcoffset() is None):
            raise ValueError('Invalid or changed review source')
        reviewer_ids.add(item.reviewer_id)
        intents, cases = meta.get('intents'), meta.get('flags')
        if (not isinstance(intents, list) or not intents
                or any(not _name(i) or i not in catalog['intents'] for i in intents)
                or not isinstance(cases, list) or any(f not in FLAGS for f in cases)
                or len(set(cases)) != len(cases) or ('multiple' in cases) != (len(intents) > 1)
                or item.intent != json.dumps(intents)):
            raise ValueError('Invalid reviewed labels')
        if not isinstance(item.spans, tuple):
            raise ValueError('Invalid reviewed spans')
        try:
            raw = [dict(start=s.start, end=s.end, label=s.label, value=text[s.start:s.end]) for s in item.spans]
            spans, bio = annotate(text, raw, catalog)
        except (TypeError, AttributeError, IndexError) as exc:
            raise ValueError('Invalid reviewed spans') from exc
        if spans != item.spans or meta.get('bio') != bio:
            raise ValueError('Reviewed spans or BIO changed')
        payload = {'id': key, 'text_sha256': record.text_sha256, 'text_version': record.text_version,
                   'guide_version': record.guide_version, 'reviewer_id': item.reviewer_id,
                   'recorded_at': record.recorded_at.isoformat(), 'evidence_reference': record.evidence_reference,
                   'intents': intents, 'flags': sorted(cases), 'spans': raw,
                   'template_family': group['template_family'], 'speaker': group['speaker']}
        fingerprint = digest(json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode('utf-8'))
        if verify_evidence(record, fingerprint) is not True:
            raise ValueError('External review evidence was not verified')
        intent = intents[0] if len(intents) == 1 else json.dumps(intents, separators=(',', ':'))
        annotations[key] = CandidateAnnotation(key, text, intent, spans, fingerprint)
        examples.append(ApprovedExample(key, text, group['template_family'], group['speaker'], fingerprint))
        actions[key], flags[key] = tuple(intents), tuple(sorted(cases))
        if cases or len(intents) != 1 or 'OUT_OF_SCOPE' in intents:
            special.add(key)
    if len(reviewer_ids) != 1:
        raise ValueError('Expected exactly one reviewer')
    split = split_connected_groups(examples, config, frozen_holdout_ids=frozen_holdout_ids)
    return AdjudicatedCorpus(CandidateDataset(MappingProxyType(annotations), split), MappingProxyType(actions),
                             MappingProxyType(flags), frozenset(special))
