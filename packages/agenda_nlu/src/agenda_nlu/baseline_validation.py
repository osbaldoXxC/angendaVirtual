"""Compare TF-IDF and CRF predictions on the same validation examples.

The caller must authenticate the corpus and experiment plan before fitting.
Neither test nor frozen holdout examples are passed to preprocessing or fitting.
"""
from dataclasses import dataclass
from typing import Mapping

from .baselines import (BioCrfBaseline, BioTrainingExample, CrfBaselineConfig,
                        IntentBaseline, IntentBaselineConfig, IntentTrainingExample)
from .bio_alignment import EntitySpan
from .candidate_dataset import CandidateDataset
from .candidate_features import prepare_candidate_features
from .entity_report import EntityPrediction, EntityReport, evaluate_entities
from .grouped_split import SplitAssignments
from .quality_report import EvaluationExample, QualityReport, report_candidate_quality
from .tokenizers import VocabularyConfig


@dataclass(frozen=True)
class ValidationContext:
    operation: str
    risk: str


@dataclass(frozen=True)
class BaselineReport:
    seed: int
    intents: QualityReport
    entities: EntityReport


def validate_baselines(
    dataset: CandidateDataset, contexts: Mapping[str, ValidationContext],
    vocabulary: VocabularyConfig, intent_ids: Mapping[str, int], tag_ids: Mapping[str, int],
    classifier: IntentBaselineConfig, crf: CrfBaselineConfig, *, max_sequence_length: int,
) -> BaselineReport:
    split = dataset.split
    if (split.holdout_status != "frozen-input" or split.assignments.keys() != dataset.annotations.keys()
            or split.group_ids.keys() != split.assignments.keys()):
        raise ValueError("A complete split with frozen holdout is required")
    partitions = {}
    for key, partition in split.assignments.items():
        group = split.group_ids[key]
        if (not isinstance(key, str) or not key or partition not in {"train", "validation", "test", "holdout"}
                or not isinstance(group, str) or not group
                or partitions.setdefault(group, partition) != partition):
            raise ValueError("Invalid or overlapping partitions")
    train = sorted(k for k, v in split.assignments.items() if v == "train")
    validation = sorted(k for k, v in split.assignments.items() if v == "validation")
    if not train or not validation or set(validation) != contexts.keys():
        raise ValueError("Provide context for precisely the validation partition")
    for context in contexts.values():
        if not isinstance(context, ValidationContext) or any(
            not isinstance(s, str) or not s or s.strip() != s for s in (context.operation, context.risk)
        ):
            raise ValueError("Invalid validation metadata")
    selected = {k: dataset.annotations[k] for k in train + validation}
    if {selected[k].text for k in train} & {selected[k].text for k in validation}:
        raise ValueError("Repeated text across partitions")
    subset = SplitAssignments({k: split.assignments[k] for k in selected},
                              {k: split.group_ids[k] for k in selected},
                              {"train": len(train), "validation": len(validation)}, split.holdout_status)
    features = prepare_candidate_features(CandidateDataset(selected, subset), vocabulary,
                                          intent_ids, tag_ids, max_sequence_length=max_sequence_length)
    labels = {i: label for label, i in tag_ids.items()}
    tokens = {k: features.tokenizer.encode(row.text) for k, row in selected.items()}
    intents = IntentBaseline(classifier)
    entities = BioCrfBaseline(crf, frozenset(tag_ids))
    intents.fit_train([IntentTrainingExample("train", selected[k].text, selected[k].intent) for k in train])
    entities.fit_train([BioTrainingExample("train", selected[k].text, tokens[k],
                                         tuple(labels[i] for i in features.examples[k].tag_ids))
                        for k in train if selected[k].intent!="OUT_OF_SCOPE"])
    predictions = intents.predict([selected[k].text for k in validation])
    intent_rows, entity_rows = [], []
    for key, prediction in zip(validation, predictions, strict=True):
        row, context = selected[key], contexts[key]
        if prediction not in intent_ids:
            raise ValueError("Unknown predicted intention")
        intent_rows.append(EvaluationExample(key, "validation", row.intent, prediction,
                                             context.operation, context.risk))
        expected = tuple(EntitySpan(s.start, s.end, s.label) for s in row.spans)
        entity_rows.append(EntityPrediction(key, "validation", row.text, expected, tokens[key],
                                            entities.predict(tokens[key]), row.intent,
                                            context.operation, context.risk))
    return BaselineReport(classifier.random_seed, report_candidate_quality(intent_rows),
                          evaluate_entities(entity_rows, tag_ids))
