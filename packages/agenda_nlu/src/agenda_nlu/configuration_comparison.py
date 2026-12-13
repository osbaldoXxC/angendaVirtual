"""Compare explicitly configured, from-scratch CPU runs on one frozen split.

This orchestrator does not approve data, select a model, publish artifacts or
run a campaign automatically. Failures abort and are never silently omitted.
"""
from collections.abc import Sequence
from dataclasses import dataclass, replace
from statistics import fmean, pstdev
from typing import Literal

from .candidate_features import FeatureDataset
from .candidate_training import train_candidate
from .grouped_split import SplitAssignments
from .models import ModelConfig
from .training_components import BatchConfig
from .training_loop import LoopConfig, TrainingResult


@dataclass(frozen=True)
class CandidateConfiguration:
    name: str
    architecture: Literal["bigru", "bilstm", "transformer"]
    model: ModelConfig
    runs: tuple[LoopConfig, ...]


@dataclass(frozen=True)
class ConfigurationComparison:
    name: str
    runs: tuple[TrainingResult, ...]
    validation_losses: tuple[float, ...]
    mean_validation_loss: float
    population_std_validation_loss: float
    loss_range: tuple[float, float]


def compare_configurations(configurations: Sequence[CandidateConfiguration], features: FeatureDataset,
                           splits: SplitAssignments, batch: BatchConfig, *,
                           train_ids: Sequence[str], validation_ids: Sequence[str]) -> tuple[ConfigurationComparison, ...]:
    """Compare five caller-fixed seeds per configuration using identical selections.

    The same feature dataset, tokenizer, partition assignments and selected IDs
    are supplied to every run. Returned losses use each run's best validation
    epoch; no test/holdout selection or winner is computed. Provenance and
    authorization remain the responsibility of the caller.
    """
    if isinstance(configurations, (str, bytes)) or not isinstance(configurations, Sequence) or not configurations:
        raise ValueError("Explicit nonempty configurations are required")
    configs = tuple(configurations)
    if (any(not isinstance(item, CandidateConfiguration) or not isinstance(item.name, str) or
            not item.name or item.name != item.name.strip() or not isinstance(item.runs, tuple) or
            len(item.runs) != 5 or any(not isinstance(run, LoopConfig) for run in item.runs)
            for item in configs) or len({item.name for item in configs}) != len(configs)):
        raise ValueError("Each distinct configuration requires exactly five explicit runs")
    seeds = tuple(run.seed for run in configs[0].runs)
    if (any(type(seed) is not int or not 0 <= seed < 2**63 for seed in seeds) or
            len(set(seeds)) != 5 or any(tuple(run.seed for run in item.runs) != seeds for item in configs)):
        raise ValueError("The same ordered five distinct seeds are required for every configuration")
    if any(any(replace(run, seed=0) != replace(item.runs[0], seed=0) for run in item.runs) for item in configs):
        raise ValueError("Only the seed may vary between runs of a configuration")
    if (isinstance(train_ids, (str, bytes)) or isinstance(validation_ids, (str, bytes)) or
            not isinstance(train_ids, Sequence) or not isinstance(validation_ids, Sequence)):
        raise ValueError("Explicit partition identities are required")
    train_selection, validation_selection = tuple(train_ids), tuple(validation_ids)
    comparisons = []
    for item in configs:
        results = tuple(train_candidate(item.architecture, item.model, batch, run, features, splits,
                                        train_ids=train_selection, validation_ids=validation_selection)
                        for run in item.runs)
        losses = tuple(result.history[result.best_epoch - 1].validation_loss for result in results)
        comparisons.append(ConfigurationComparison(item.name, results, losses, fmean(losses), pstdev(losses),
                                                   (min(losses), max(losses))))
    return tuple(comparisons)
