import unittest
from unittest.mock import patch
import torch
from agenda_nlu.candidate_dataset import CandidateAnnotation, CandidateDataset
from agenda_nlu.grouped_split import SplitAssignments
from agenda_nlu.models import ModelConfig, create_model
from agenda_nlu.review_agreement import Span
from agenda_nlu.tokenizers import VocabularyConfig, build_from_train
from agenda_nlu.validation_evaluation import EvaluationMetadata, evaluate_validation

class ValidationEvaluationTest(unittest.TestCase):
    def setUp(self):
        self.tokenizer = build_from_train(["mañana hoy"], VocabularyConfig("word", "<pad>", "<unk>", (), 1, 10))
        self.model = create_model("bigru", ModelConfig(len(self.tokenizer.vocabulary), 0, 2, 3, 4, 3, 1, 0.0))
        self.splits = {"train": "train", "v1": "validation", "v2": "validation", "test": "test", "h": "holdout"}
        annotations = {key: CandidateAnnotation(key, "mañana", "crear", (Span(0, 6, "fecha"),), "fp") for key in self.splits}
        self.dataset = CandidateDataset(annotations, SplitAssignments(self.splits, {key: key for key in self.splits}, {}, "frozen-input"))
        self.metadata = {key: EvaluationMetadata("crear", "bajo") for key in self.splits}
        self.intents = {"crear": 0, "borrar": 1}
        self.tags = {"O": 0, "B-fecha": 1, "I-fecha": 2}

    def predict(self, index):
        with torch.no_grad():
            self.model.intent_head.weight.zero_()
            self.model.intent_head.bias.copy_(torch.tensor([3.0, 0.0]))
            self.model.tag_head.weight.zero_()
            self.model.tag_head.bias.zero_()
            self.model.tag_head.bias[index] = 3

    def evaluate(self, ids=("v1", "v2"), dataset=None):
        return evaluate_validation(self.model, self.tokenizer, dataset or self.dataset, self.intents, self.tags,
                                   self.metadata, validation_ids=ids, batch_size=2, max_sequence_length=4)

    def test_real_predictions_feed_reports(self):
        self.predict(1)
        report = self.evaluate()
        self.assertEqual(report.intents.overall.correct_intents, 2)
        self.assertEqual(report.entities_for_decoded.overall.micro.true_positive, 2)
        self.assertEqual(report.invalid_bio_ids, ())

    def test_invalid_bio_is_recorded_as_rejection(self):
        self.predict(2)
        report = self.evaluate()
        self.assertEqual(report.invalid_bio_ids, ("v1", "v2"))
        self.assertEqual(report.intents.overall.accepted, 0)
        self.assertIsNone(report.entities_for_decoded)

    def test_test_holdout_and_cross_group_rejected_before_inference(self):
        with patch("agenda_nlu.validation_evaluation.infer_batch") as infer:
            for ids in (("v1", "test"), ("h",), ("v1", "v1")):
                with self.assertRaises(ValueError):
                    self.evaluate(ids)
            groups = dict(self.dataset.split.group_ids)
            groups["test"] = groups["v1"]
            invalid = CandidateDataset(self.dataset.annotations, SplitAssignments(self.splits, groups, {}, "frozen-input"))
            with self.assertRaises(ValueError):
                self.evaluate(dataset=invalid)
            infer.assert_not_called()
