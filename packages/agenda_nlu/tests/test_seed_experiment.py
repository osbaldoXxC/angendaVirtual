from dataclasses import replace
import unittest

import torch

from agenda_nlu.seed_experiment import mean_head
from agenda_nlu.subword_intents import features, SubwordIntentModel
from agenda_nlu.weak_training import Record


class SeedExperimentTest(unittest.TestCase):
    def test_averaging_before_calibration_preserves_mean_logits(self):
        rows = [Record(str(i), text, "train", str(i), label, (), "synthetic") for i,(text,label)
                in enumerate([("mi cita de prueba","A"), ("mi cita de mañana","B")])]
        vectors = features(rows, "prefix")
        width = sum(len(v.idf_) for v in vectors)
        weight = torch.arange(width*2, dtype=torch.float32).reshape(2,width)/width
        left = SubwordIntentModel(vectors, ("A","B"), weight, .5, "prefix")
        right = SubwordIntentModel(vectors, ("A","B"), -weight*.25, 2., "prefix")
        valid = [replace(rows[0], id="v", group="v", split="validation", text="otra cita de prueba")]
        result, info = mean_head([left,right], valid)
        texts = ["otra cita", "mi cita de mañana"]
        expected = (left.logits(texts)*left.temperature + right.logits(texts)*right.temperature)/2
        torch.testing.assert_close(result.logits(texts)*info["temperature"], expected)
        self.assertLessEqual(info["calibrated_validation_nll"], info["validation_nll"])
        with self.assertRaises(ValueError):
            mean_head([left,right], rows)
        right.names = ("B","A")
        with self.assertRaises(ValueError):
            mean_head([left,right], valid)
        right.names = left.names
        right.vectorizers = features(rows, "prefix")
        right.vectorizers[0].idf_ = right.vectorizers[0].idf_ + 1.
        with self.assertRaises(ValueError):
            mean_head([left,right], valid)
