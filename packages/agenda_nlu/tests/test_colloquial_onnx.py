import unittest

import numpy as np
import torch

from agenda_nlu.colloquial_onnx import Single, decision
from agenda_nlu.models import ModelConfig, create_model


class OnnxTest(unittest.TestCase):
    def test_unpadded_export_matches_packed_eval(self):
        model = create_model("bigru", ModelConfig(8, 0, 2, 3, 4, 4, 1, .1)).eval()
        with torch.no_grad():
            for tokens in ([1], [2, 3, 1, 7]):
                x = torch.tensor([tokens])
                original = model(x, x.ne(0))
                actual = Single(model).eval()(x)
                torch.testing.assert_close(original[0], actual[0])
                torch.testing.assert_close(original[1], actual[1])

    def test_rejection_has_no_spans_and_nonfinite_scores_fail(self):
        labels = ["OUT_OF_SCOPE", "QUERY_EVENTS"]
        tags = {"O": 0, "B-TIME": 1, "I-TIME": 2}
        spans = np.array([[[0., 3., 0.]]])
        for logits, expected in (([[2., 1.]], (labels[0], [])), ([[1., 2.]], (labels[1], [1]))):
            self.assertEqual(decision((np.array(logits), spans), labels, tags), expected)
        with self.assertRaises(ValueError):
            decision((np.array([[np.nan, 0.]]), spans), labels, tags)
