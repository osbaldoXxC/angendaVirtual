from unittest import TestCase
from unittest.mock import patch

from agenda_nlu.baseline_validation import ValidationContext, validate_baselines
from agenda_nlu.entity_report import summarize_label_trials
from agenda_nlu.baselines import CrfBaselineConfig, IntentBaselineConfig
from agenda_nlu.candidate_dataset import CandidateAnnotation, CandidateDataset
from agenda_nlu.grouped_split import SplitAssignments
from agenda_nlu.review_agreement import Span
from agenda_nlu.tokenizers import VocabularyConfig


class BaselineValidationTests(TestCase):
    def setUp(self):
        self.parts = {"a": "train", "b": "train", "c": "validation", "d": "test", "e": "holdout"}
        self.groups = {k: k for k in self.parts}
        self.rows = {
            "a": CandidateAnnotation("a", "uno", "A", (), "a"),
            "b": CandidateAnnotation("b", "dos", "B", (), "b"),
            "c": CandidateAnnotation("c", "tres", "A", (Span(0, 4, "number"),), "c"),
            "d": None, "e": None,  # Access to either annotation would break preparation.
        }

    def evaluate(self):
        split = SplitAssignments(self.parts, self.groups, {}, "frozen-input")
        return validate_baselines(
            CandidateDataset(self.rows, split), {"c": ValidationContext("read", "low")},
            VocabularyConfig("word", "<pad>", "<unk>", (), 1, 20), {"A": 0, "B": 1},
            {"O": 0, "B-number": 1, "I-number": 2},
            IntentBaselineConfig(1, 1, 1, 20, False, "l2", 1., 10, "lbfgs", 42),
            CrfBaselineConfig(1, 1, 1, .1, .1, 10, True), max_sequence_length=10)

    @patch("agenda_nlu.baseline_validation.BioCrfBaseline")
    @patch("agenda_nlu.baseline_validation.IntentBaseline")
    def test_same_partition_for_both_reports(self, intent, crf):
        intent.return_value.predict.return_value = ("A",)
        crf.return_value.predict.return_value = ("B-number",)
        report = self.evaluate()
        for model in (intent, crf):
            self.assertEqual([r.text for r in model.return_value.fit_train.call_args.args[0]], ["uno", "dos"])
        self.assertEqual(report.intents.overall.correct_intents, 1)
        self.assertEqual(report.entities.quality.overall.micro.f1, 1)
        self.assertEqual(report.seed, 42)

    @patch("agenda_nlu.baseline_validation.BioCrfBaseline")
    @patch("agenda_nlu.baseline_validation.IntentBaseline")
    def test_rejects_train_holdout_group_crossing_before_fitting(self, intent, crf):
        self.groups["e"] = "a"
        with self.assertRaisesRegex(ValueError, "overlapping"):
            self.evaluate()
        intent.assert_not_called()
        crf.assert_not_called()

    def test_rejects_repeated_train_validation_text(self):
        self.groups["e"] = "e"
        self.rows["c"] = CandidateAnnotation("c", "uno", "A", (), "c")
        with self.assertRaisesRegex(ValueError, "Repeated"):
            self.evaluate()

    def test_label_trial_summary_preserves_order_and_omits_undefined_from_mean(self):
        result = summarize_label_trials([
            {"x": (1, 2, 2)}, {"y": (0, 1, 0), "x": (0, 0, 0)}, {"x": (1, 1, 1)}
        ])
        self.assertEqual(result["x"]["counts"], [
            {"true_positive": 1, "predicted": 2, "support": 2},
            {"true_positive": 0, "predicted": 0, "support": 0},
            {"true_positive": 1, "predicted": 1, "support": 1},
        ])
        self.assertEqual(result["x"]["f1"], [0.5, None, 1.0])
        self.assertEqual(result["x"]["mean_f1"], 0.75)
        self.assertEqual(result["x"]["population_sd_f1"], 0.25)
        self.assertEqual(result["y"]["mean_f1"], 0.0)
        self.assertEqual(result["y"]["f1"], [None, 0.0, None])
