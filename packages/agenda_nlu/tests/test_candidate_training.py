import unittest
from unittest.mock import patch

from agenda_nlu.candidate_dataset import CandidateAnnotation, CandidateDataset
from agenda_nlu.candidate_features import CandidateFeatures, FeatureDataset, prepare_candidate_features
from agenda_nlu.candidate_training import train_candidate
from agenda_nlu.grouped_split import SplitAssignments
from agenda_nlu.models import ModelConfig
from agenda_nlu.tokenizers import VocabularyConfig
from agenda_nlu.training_components import BatchConfig, LossConfig
from agenda_nlu.training_loop import LoopConfig
from agenda_nlu.training_step import TrainingStepConfig


class CandidateTrainingTest(unittest.TestCase):
    def setUp(self):
        self.assignments = {"a": "train", "b": "validation", "c": "test", "d": "holdout"}
        self.splits = SplitAssignments(self.assignments, {key: key for key in self.assignments},
                                       {value: 1 for value in self.assignments.values()}, "frozen-input")
        annotations = {key: CandidateAnnotation(key, text, "intent", (), "fingerprint")
                       for key, text in zip(self.assignments, ("uno", "dos", "tres", "cuatro"))}
        self.features = prepare_candidate_features(
            CandidateDataset(annotations, self.splits), VocabularyConfig("word", "<pad>", "<unk>", (), 1, 10),
            {"intent": 0}, {"O": 0}, max_sequence_length=4)
        size = len(self.features.tokenizer.vocabulary)
        self.model = ModelConfig(size, 0, 1, 1, 4, 3, 1, 0.0)
        self.batch = BatchConfig(size, 0, 1, 1, 4, 2)
        self.config = LoopConfig(1, 1, 1, 1, 0.01, 0.0,
                                 TrainingStepConfig(LossConfig(1.0, 1.0), 1.0, True))

    def run_candidate(self, features=None, splits=None, train_ids=("a",), validation_ids=("b",)):
        return train_candidate("bigru", self.model, self.batch, self.config,
                               features or self.features, splits or self.splits,
                               train_ids=train_ids, validation_ids=validation_ids)

    def test_prepared_features_train_and_keep_eval_vocabulary_out(self):
        self.assertNotIn("dos", self.features.tokenizer.vocabulary)
        result = self.run_candidate()
        self.assertEqual(len(result.history), 1)
        self.assertEqual(result.best_epoch, 1)

    def test_cross_partition_selections_fail_before_training(self):
        with patch("agenda_nlu.candidate_training.train_from_scratch") as train:
            for train_ids, validation_ids in [(('c',), ('b',)), (('d',), ('b',)),
                                              (('a',), ('c',)), (('a',), ('d',)),
                                              (('a', 'a'), ('b',))]:
                with self.subTest(train_ids=train_ids, validation_ids=validation_ids):
                    with self.assertRaises(ValueError):
                        self.run_candidate(train_ids=train_ids, validation_ids=validation_ids)
            train.assert_not_called()

    def test_tampered_partition_group_and_unfrozen_holdout_rejected(self):
        bad = dict(self.features.examples)
        old = bad["c"]
        bad["c"] = CandidateFeatures(old.example_id, "train", old.token_ids, old.intent_id,
                                     old.tag_ids, old.consensus_fingerprint)
        with patch("agenda_nlu.candidate_training.train_from_scratch") as train:
            with self.assertRaises(ValueError):
                self.run_candidate(features=FeatureDataset(self.features.tokenizer, bad, "frozen-input"))
            groups = dict(self.splits.group_ids)
            groups["c"] = groups["a"]
            with self.assertRaises(ValueError):
                self.run_candidate(splits=SplitAssignments(self.assignments, groups, self.splits.counts, "frozen-input"))
            with self.assertRaises(ValueError):
                self.run_candidate(features=FeatureDataset(self.features.tokenizer, self.features.examples, "new-unfrozen"))
            train.assert_not_called()


if __name__ == "__main__":
    unittest.main()
