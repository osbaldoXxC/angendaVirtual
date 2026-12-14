from types import SimpleNamespace
import unittest
from unittest.mock import Mock

import torch

from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.colloquial_sweep import evaluate
from agenda_nlu.tokenizers import TokenSpan


class ColloquialSweepTest(unittest.TestCase):
    def test_evaluate_decodes_padded_bio_logits_into_the_expected_span(self):
        names = ("CREATE_EVENT", "OUT_OF_SCOPE")
        tags = {"O": 0, "B-TITLE": 1, "I-TITLE": 2}
        row = SimpleNamespace(
            text="cita dental", intent="CREATE_EVENT", spans=(EntitySpan(0, 11, "TITLE"),)
        )
        tokens = (TokenSpan("cita", 0, 4, 1), TokenSpan("dental", 5, 11, 2))
        words = torch.tensor([[1, 2, 0]])
        mask = torch.tensor([[True, True, False]])
        model = Mock(return_value=(
            torch.tensor([[5.0, 0.0]]),
            torch.tensor([[[0.0, 5.0, 0.0], [0.0, 0.0, 5.0], [0.0, 5.0, 0.0]]]),
            None,
        ))
        valid = [([(row, tokens)], words, mask, None, None)]

        metrics = evaluate(model, valid, names, tags)

        self.assertEqual(metrics["exact_frames"], 1)
        self.assertEqual(metrics["entity_micro_f1"], 1.0)


if __name__ == "__main__":
    unittest.main()
