from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import torch

from agenda_nlu.family_calibration import metrics, review_scores
from agenda_nlu.weak_training import Record
from agenda_nlu.validation_evaluation import _accepted_known_intent, evaluate_development


class FamilyCalibrationTest(unittest.TestCase):
    names = ("CREATE_EVENT","OUT_OF_SCOPE")
    def setUp(self):
        self.rows = [Record(str(i),"texto "+str(i),"train",str(i),name,(),"synthetic-test")
                     for i,name in enumerate(self.names)]
        self.held = [replace(r,split="validation") for r in self.rows]
        self.logits = torch.tensor([[3.,-2.],[-1.,3.]])

    def test_ranking_calibration_uses_original_training_rows_only(self):
        scores,temperature,trials = review_scores(self.rows,self.held,self.names,self.logits)
        self.assertEqual(temperature,.5)
        self.assertTrue(all(item["correct"]==2 for item in trials))
        self.assertEqual(scores["1"]["intent"],"OUT_OF_SCOPE")
        self.assertLess(scores["1"]["margin"],scores["0"]["margin"])
        self.assertEqual(set(scores["0"]),{"intent","confidence","margin"})
        for change in (dict(id="other"),dict(group="other"),dict(split="test"),dict(intent=self.names[1])):
            with self.assertRaises(ValueError):
                review_scores(self.rows,[replace(self.held[0],**change),self.held[1]],self.names,self.logits)
        with self.assertRaises(ValueError):
            review_scores(self.rows,self.held[:1]*2,self.names,self.logits)

    def test_scores_count_perfect_confidence_and_reject_nonfinite_logits(self):
        labels = torch.tensor([0,1])
        report = metrics(torch.tensor([[999.,0.],[999.,0.]]),labels,1.)
        self.assertEqual(report["ece_10"],.5)
        self.assertEqual(report["brier"],1.)
        for invalid in (self.logits*float("nan"),self.logits[:1]):
            with self.assertRaises(ValueError):
                metrics(invalid,labels,1.)

    def test_evaluation_rejects_unrecognized_proposal_before_reading_input(self):
        with TemporaryDirectory() as directory:
            missing = Path(directory) / "must-not-be-read.jsonl"
            with self.assertRaisesRegex(ValueError, "proposal SHA"):
                evaluate_development(missing, "0" * 64, "wrong-proposal")

    def test_accepted_intent_excludes_out_of_scope_even_when_it_has_maximum_logit(self):
        logits = torch.tensor([1.0, 9.0, 2.0])
        self.assertEqual(_accepted_known_intent(logits, [0, 2], {0: "QUERY", 1: "OUT_OF_SCOPE", 2: "CREATE"}),
                         "CREATE")
