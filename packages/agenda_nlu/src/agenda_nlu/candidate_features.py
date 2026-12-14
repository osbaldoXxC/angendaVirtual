"""Prepare candidate NLU features without fitting on evaluation partitions.

No data is loaded, model trained, threshold chosen, or model served. A caller
must independently establish corpus approval and review provenance before use.
"""
from dataclasses import dataclass
from types import MappingProxyType
from typing import Mapping

from .bio_alignment import EntitySpan, spans_to_bio_ids
from .candidate_dataset import CandidateDataset
from .tokenizers import FrozenTokenizer, VocabularyConfig, build_from_train


@dataclass(frozen=True)
class CandidateFeatures:
    example_id: str
    split: str
    token_ids: tuple[int, ...]
    intent_id: int
    tag_ids: tuple[int, ...]
    consensus_fingerprint: str


@dataclass(frozen=True)
class FeatureDataset:
    tokenizer: FrozenTokenizer
    examples: Mapping[str, CandidateFeatures]
    holdout_status: str
    rejection_intent_id: int | None = None


def _catalog(catalog: Mapping[str, int], *, require_o: bool = False) -> None:
    if (not isinstance(catalog, Mapping) or not catalog
            or any(not isinstance(label, str) or not label or label != label.strip()
                   or type(index) is not int for label, index in catalog.items())
            or set(catalog.values()) != set(range(len(catalog)))
            or (require_o and "O" not in catalog)):
        raise ValueError("An explicit contiguous label catalog is required")


def prepare_candidate_features(dataset: CandidateDataset, tokenizer_config: VocabularyConfig,
                               intent_ids: Mapping[str, int], tag_ids: Mapping[str, int], *,
                               max_sequence_length: int) -> FeatureDataset:
    """Fit a frozen word/character tokenizer only on train, then align spans.

    Each example retains its assigned partition; this does not certify the
    candidate's provenance, freeze a newly proposed holdout, train a model, or
    approve any label catalog. Overlong or unaligned examples are rejected.
    """
    if not isinstance(dataset, CandidateDataset) or not isinstance(tokenizer_config, VocabularyConfig):
        raise TypeError("An explicit candidate dataset and tokenizer config are required")
    if type(max_sequence_length) is not int or max_sequence_length < 1:
        raise ValueError("An explicit positive sequence limit is required")
    _catalog(intent_ids); _catalog(tag_ids, require_o=True)
    assignments = dataset.split.assignments
    if not dataset.annotations or dataset.annotations.keys() != assignments.keys() or dataset.annotations.keys() != dataset.split.group_ids.keys():
        raise ValueError("Dataset, group and partition identities must match")
    allowed = {"train", "validation", "test", "holdout"}
    group_splits: dict[str, str] = {}
    for example_id, split in assignments.items():
        if split not in allowed:
            raise ValueError("Unknown partition")
        group = dataset.split.group_ids[example_id]
        if not isinstance(group, str) or not group or (group in group_splits and group_splits[group] != split):
            raise ValueError("Connected groups must remain in one partition")
        group_splits[group] = split
    train_ids = sorted(example_id for example_id, split in assignments.items() if split == "train")
    if not train_ids:
        raise ValueError("A nonempty train partition is required")
    tokenizer = build_from_train((dataset.annotations[example_id].text for example_id in train_ids), tokenizer_config)
    features: dict[str, CandidateFeatures] = {}
    for example_id in sorted(dataset.annotations):
        annotation = dataset.annotations[example_id]
        if annotation.example_id != example_id or annotation.intent not in intent_ids:
            raise ValueError("Example identity or intention label is not in the explicit catalog")
        tokens = tokenizer.encode(annotation.text)
        if not tokens or len(tokens) > max_sequence_length:
            raise ValueError("Example exceeds sequence bounds or has no tokens")
        entities = tuple(EntitySpan(span.start, span.end, span.label) for span in annotation.spans)
        labels = spans_to_bio_ids(annotation.text, tokens, entities, tag_ids)
        features[example_id] = CandidateFeatures(example_id, assignments[example_id],
                                                   tuple(token.token_id for token in tokens),
                                                   intent_ids[annotation.intent], labels,
                                                   annotation.consensus_fingerprint)
    return FeatureDataset(tokenizer, MappingProxyType(features), dataset.split.holdout_status,
                          intent_ids.get("OUT_OF_SCOPE"))
