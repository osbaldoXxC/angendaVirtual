from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import torch

from agenda_nlu.curation import encode, save_version
from agenda_nlu.scope_comparison import compare_ranking, fit_binary, fit_detector, scores_from_training
from agenda_nlu.scope_export import fit
from agenda_nlu.weak_training import EntitySpan, Record


class ScopeComparisonTest(unittest.TestCase):
    def setUp(self):
        self.inside = Record("a","Agenda revisión","train","appointments","CREATE_EVENT",(),"synthetic")
        self.outside = Record("b","Compra un libro","train","purchases","OUT_OF_SCOPE",(),"synthetic")
        self.held = Record("c","Dime el clima","validation","forecast","OUT_OF_SCOPE",(),"synthetic")

    def test_training_rejects_scope_slots_and_cross_split_leakage(self):
        train = [self.inside,self.outside]
        for row in (replace(self.held,split="test"),replace(self.held,group="purchases"),
                    replace(self.held,text=self.inside.text),replace(self.held,spans=(EntitySpan(0,4,"DATE"),))):
            with self.assertRaises(ValueError):
                fit_detector(train,[row])
        with self.assertRaises(ValueError):
            fit(train+[self.held],None)
        with self.assertRaises(ValueError):
            fit_detector(train[:1],[self.held])

    def test_training_is_repeatable_and_does_not_change_input_weights_or_rng(self):
        features = torch.tensor([[1.,0.],[0.,1.],[1.,0.]])
        target,weights = torch.tensor([1.,0.,1.]),torch.tensor([.5,1.,.5])
        previous = torch.get_rng_state()
        first = fit_binary(features,target,weights)
        second = fit_binary(features,target,weights)
        torch.testing.assert_close(first(features),second(features),rtol=0,atol=0)
        self.assertTrue(torch.equal(previous,torch.get_rng_state()))
        self.assertEqual(weights.tolist(),[.5,1.,.5])
        with self.assertRaises(ValueError):
            fit_binary(features,target,weights*float("nan"))

    def test_ranking_does_not_split_ties_or_learn_action_thresholds(self):
        rows = [dict(refusal=i<2,binary=1. if i<2 else 0.,correct=True) for i in range(20)]
        result = compare_ranking(rows,"binary")
        self.assertEqual(result["average_precision"],1.)
        self.assertEqual(result["review"][1]["selected"],0)
        self.assertEqual(result["review"][2]["selected"],2)
        self.assertEqual(result["review"][2]["recall"],1.)
        rows[0]["binary"] = float("nan")
        with self.assertRaises(ValueError):
            compare_ranking(rows,"binary")

    def test_review_scores_must_be_bound_to_the_exact_original_ids_and_digest(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            raw = encode([dict(id="a",intent="CREATE_EVENT",margin=.1,confidence=.4)])
            saved = save_version(root,"family-scores",raw)
            calibration = dict(scores_sha256=saved["sha256"])
            self.assertEqual(set(scores_from_training(root,calibration,[self.inside])),{"a"})
            with self.assertRaises(ValueError):
                scores_from_training(root,calibration,[self.outside])
            (root/saved["file"]).write_bytes(raw+b" ")
            with self.assertRaises(ValueError):
                scores_from_training(root,calibration,[self.inside])
