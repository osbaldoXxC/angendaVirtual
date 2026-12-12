"""Deterministic connected-group split for externally approved examples.

No corpus, training, annotation or external I/O is performed by this module.
Human approval references are inputs, not evidence verified by this algorithm.
"""

from dataclasses import dataclass
from fractions import Fraction
from hashlib import sha256
from types import MappingProxyType
from typing import Literal, Mapping, Sequence

Split = Literal["train", "validation", "test", "holdout"]
_SPLITS: tuple[Split, ...] = ("train", "validation", "test", "holdout")


@dataclass(frozen=True)
class ApprovedExample:
    example_id: str
    text: str
    template_family: str
    speaker: str
    approval_reference: str


@dataclass(frozen=True)
class SplitConfig:
    seed: str
    train_weight: int
    validation_weight: int
    test_weight: int
    holdout_weight: int


@dataclass(frozen=True)
class SplitAssignments:
    assignments: Mapping[str, Split]
    group_ids: Mapping[str, str]
    counts: Mapping[Split, int]
    holdout_status: Literal["frozen-input", "new-unfrozen"]


def split_connected_groups(examples: Sequence[ApprovedExample], config: SplitConfig, *,
                           frozen_holdout_ids: frozenset[str] | None = None) -> SplitAssignments:
    """Allocate each connected component intact; weights target counts, not guarantees.

    Any shared template family, speaker or exactly equal text connects examples
    transitively. If an existing holdout is supplied, its membership is exact:
    any component connecting it to another example fails closed. Otherwise a
    new holdout is proposed, not certified frozen. Group-size effects can
    prevent target proportions; counts expose the actual allocation.
    """
    if not isinstance(config.seed, str) or not config.seed:
        raise ValueError("An explicit seed is required")
    weights = (config.train_weight, config.validation_weight, config.test_weight, config.holdout_weight)
    if any(type(weight) is not int or weight <= 0 for weight in weights):
        raise ValueError("All four partition weights must be positive integers")
    if not examples:
        raise ValueError("Explicit approved examples are required")
    identifiers: set[str] = set()
    for item in examples:
        if not isinstance(item, ApprovedExample) or any(not isinstance(value, str) or not value for value in (
                item.example_id, item.text, item.template_family, item.speaker, item.approval_reference)):
            raise ValueError("Every example requires explicit identity, text, group keys and approval reference")
        if item.example_id in identifiers:
            raise ValueError("Example IDs must be unique")
        identifiers.add(item.example_id)
    if frozen_holdout_ids is not None:
        if (not isinstance(frozen_holdout_ids, frozenset) or not frozen_holdout_ids or
                any(not isinstance(item, str) or not item for item in frozen_holdout_ids) or
                not frozen_holdout_ids.issubset(identifiers)):
            raise ValueError("Frozen holdout must be a nonempty set of existing example IDs")

    parent = list(range(len(examples)))

    def find(index: int) -> int:
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    def union(left: int, right: int) -> None:
        a, b = find(left), find(right)
        if a != b:
            parent[max(a, b)] = min(a, b)

    seen: dict[tuple[str, str], int] = {}
    for index, example in enumerate(examples):
        for key in (("family", example.template_family), ("speaker", example.speaker), ("text", example.text)):
            if key in seen:
                union(index, seen[key])
            else:
                seen[key] = index
    groups: dict[int, list[str]] = {}
    for index, example in enumerate(examples):
        groups.setdefault(find(index), []).append(example.example_id)
    components = [tuple(sorted(group)) for group in groups.values()]
    if frozen_holdout_ids is not None:
        for component in components:
            members = frozenset(component)
            if members & frozen_holdout_ids and not members <= frozen_holdout_ids:
                raise ValueError("Frozen holdout is connected to a non-holdout example")
        remaining_components = [component for component in components if component[0] not in frozen_holdout_ids]
        if len(remaining_components) < 3:
            raise ValueError("Connected components cannot populate train, validation and test")
    elif len(components) < len(_SPLITS):
        raise ValueError("Connected components cannot populate four partitions")

    def order(component: tuple[str, ...]) -> tuple[bytes, tuple[str, ...]]:
        # Length-prefixing avoids ambiguity and never hashes the example text.
        digest = sha256()
        for value in (config.seed, *component):
            encoded = value.encode("utf-8")
            digest.update(len(encoded).to_bytes(8, "big"))
            digest.update(encoded)
        return digest.digest(), component

    components.sort(key=order)
    counts: dict[Split, int] = {split: 0 for split in _SPLITS}
    assignments: dict[str, Split] = {}
    group_ids: dict[str, str] = {}
    if frozen_holdout_ids is not None:
        for component in components:
            if component[0] in frozen_holdout_ids:
                for example_id in component:
                    assignments[example_id] = "holdout"
                    group_ids[example_id] = component[0]
                counts["holdout"] += len(component)
        eligible = _SPLITS[:3]
        allocatable = len(examples) - len(frozen_holdout_ids)
        allocation_weights = weights[:3]
        remaining_components.sort(key=order)
    else:
        eligible = _SPLITS
        allocatable = len(examples)
        allocation_weights = weights
        remaining_components = components
    total_weight = sum(allocation_weights)
    targets = {split: Fraction(allocatable * weight, total_weight) for split, weight in zip(eligible, allocation_weights)}
    for component in remaining_components:
        # Greatest relative shortfall, deterministic split-order tie break.
        selected = max(eligible, key=lambda split: (targets[split] - counts[split]) / targets[split])
        group_id = component[0]
        for example_id in component:
            assignments[example_id] = selected
            group_ids[example_id] = group_id
        counts[selected] += len(component)
    if any(counts[split] == 0 for split in _SPLITS):
        raise ValueError("Connected groups could not populate all required partitions")
    return SplitAssignments(MappingProxyType(assignments), MappingProxyType(group_ids), MappingProxyType(counts),
                            "frozen-input" if frozen_holdout_ids is not None else "new-unfrozen")
