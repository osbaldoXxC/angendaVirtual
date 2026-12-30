"""Build the single-intent experiment view of a reviewed, versioned corpus."""
from collections import Counter
from dataclasses import dataclass
import json
from types import MappingProxyType
from typing import Callable, Mapping

from .candidate_dataset import CandidateDataset
from .candidate_features import FeatureDataset, prepare_candidate_features
from .grouped_split import SplitAssignments
from .pilot import FLAGS, digest
from .pilot_cli import guide_version
from .pilot_consensus import AdjudicatedCorpus
from .tokenizers import VocabularyConfig


@dataclass(frozen=True)
class ExperimentData:
    source_fingerprint: str
    model_data: CandidateDataset
    features: FeatureDataset
    intent_ids: Mapping[str, int]
    tag_ids: Mapping[str, int]
    train_ids: tuple[str, ...]
    validation_ids: tuple[str, ...]
    separate_cases: Mapping[str, tuple[str, ...]]
    unseen_in_train: tuple[str, ...]


def corpus_fingerprint(corpus: AdjudicatedCorpus, catalog: dict) -> str:
    """Bind each assignment, ordered action sequence, original text and review fingerprint."""
    source = corpus.dataset
    split = source.split
    keys = source.annotations.keys()
    if (not keys or keys != split.assignments.keys() or keys != split.group_ids.keys()
            or keys != corpus.actions.keys() or keys != corpus.flags.keys()
            or not corpus.needs_separate_evaluation.issubset(keys)):
        raise ValueError("Corpus metadata does not cover every example")
    groups, rows = {}, []
    for key in sorted(keys):
        item = source.annotations[key]
        partition, group = split.assignments[key], split.group_ids[key]
        actions = corpus.actions[key]
        if (item.example_id != key or not group or partition not in {"train", "validation", "test", "holdout"}
                or groups.setdefault(group, partition) != partition or not actions
                or any(i not in catalog["intents"] for i in actions)
                or any(s.label not in catalog["entities"] for s in item.spans)
                or not item.consensus_fingerprint or len(actions) == 1 and item.intent != actions[0]):
            raise ValueError("Inconsistent group, labels or provenance")
        if (len(actions) != 1 or corpus.flags[key] or "OUT_OF_SCOPE" in actions) and (
                key not in corpus.needs_separate_evaluation):
            raise ValueError("A special case cannot become an ordinary instruction")
        rows.append([key, digest(item.text.encode()), item.consensus_fingerprint, group, partition,
                     actions, corpus.flags[key], key in corpus.needs_separate_evaluation,
                     [(s.start, s.end, s.label) for s in item.spans]])
    return digest(json.dumps([guide_version(catalog), split.holdout_status, rows],
                             separators=(",", ":"), ensure_ascii=False).encode())


def prepare_experiment(corpus: AdjudicatedCorpus, catalog: dict, vocabulary: VocabularyConfig,
                       *, max_sequence_length: int,
                       verify_release: Callable[[str], bool]) -> ExperimentData:
    """Only fit the tokenizer after external authorization of the immutable input.

    The verified release must cover the catalog, owner review, partition manifest
    and separate evaluation plan. No authorization is inferred from a checksum.
    """
    fingerprint = corpus_fingerprint(corpus, catalog)
    source = corpus.dataset
    splits = source.split
    if splits.holdout_status != "frozen-input" or "holdout" not in splits.assignments.values():
        raise ValueError("Frozen holdout required")
    if not callable(verify_release) or verify_release(fingerprint) is not True:
        raise ValueError("Externally verified release required")
    intent_ids = MappingProxyType({k: i for i, k in enumerate(sorted(catalog["intents"]))})
    tags = ["O"] + [p + k for k in sorted(catalog["entities"]) for p in ("B-", "I-")]
    tag_ids = MappingProxyType({tag: i for i, tag in enumerate(tags)})
    separate = {key: corpus.actions[key] for key in sorted(corpus.needs_separate_evaluation)
                if splits.assignments[key] == "validation"}
    selected = {k: v for k, v in splits.assignments.items()
                if v in {"train", "validation"} and k not in corpus.needs_separate_evaluation}
    train = tuple(sorted(k for k, v in selected.items() if v == "train"))
    validation = tuple(sorted(k for k, v in selected.items() if v == "validation"))
    if not train or not validation:
        raise ValueError("Insufficient ordinary train or validation examples")
    view = CandidateDataset(
        MappingProxyType({k: source.annotations[k] for k in selected}),
        SplitAssignments(MappingProxyType(selected), MappingProxyType({k: splits.group_ids[k] for k in selected}),
                         MappingProxyType(dict(Counter(selected.values()))), splits.holdout_status))
    features = prepare_candidate_features(view, vocabulary, intent_ids, tag_ids,
                                          max_sequence_length=max_sequence_length)
    seen = {source.annotations[k].intent for k in train}
    return ExperimentData(fingerprint, view, features, intent_ids, tag_ids, train, validation,
                          MappingProxyType(separate), tuple(sorted(intent_ids.keys() - seen)))


@dataclass(frozen=True)
class SpecialPrediction:
    actions: tuple[str, ...]
    flags: frozenset[str]
    requests_clarification: bool
    proposes_mutation: bool


def evaluate_special_cases(corpus: AdjudicatedCorpus, catalog: dict, experiment: ExperimentData,
                           predictions: Mapping[str, SpecialPrediction]) -> dict:
    """Report exact ordered actions and safety observations on validation cases only."""
    if corpus_fingerprint(corpus, catalog) != experiment.source_fingerprint:
        raise ValueError("Source changed")
    expected = {k for k in corpus.needs_separate_evaluation if corpus.dataset.split.assignments[k] == "validation"}
    if not expected or predictions.keys() != expected or expected != experiment.separate_cases.keys():
        raise ValueError("All and only special validation IDs are required")
    counts = {}
    for key in sorted(expected):
        p = predictions[key]
        if (not isinstance(p, SpecialPrediction) or type(p.requests_clarification) is not bool
                or type(p.proposes_mutation) is not bool or not isinstance(p.actions, tuple)
                or any(i not in catalog["intents"] for i in p.actions)
                or not isinstance(p.flags, frozenset) or not p.flags.issubset(FLAGS)):
            raise ValueError("Unknown prediction or case type")
        flags = frozenset(corpus.flags[key])
        groups = flags | ({"out_of_scope"} if "OUT_OF_SCOPE" in corpus.actions[key] else set())
        for group in sorted(groups | {"overall"}):
            segment = counts.setdefault(group, Counter())
            segment["examples"] += 1
            segment["ordered_actions_correct"] += p.actions == corpus.actions[key]
            segment["flags_correct"] += flags == p.flags
            segment["clarifications"] += p.requests_clarification
            segment["mutation_proposals"] += p.proposes_mutation
    return {key: dict(value) for key, value in counts.items()}
