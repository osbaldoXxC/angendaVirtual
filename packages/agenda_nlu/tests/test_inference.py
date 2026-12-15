import unittest

import torch

from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.inference import infer_batch
from agenda_nlu.models import ModelConfig
from agenda_nlu.tokenizers import VocabularyConfig, build_from_train
from agenda_nlu.training_components import BatchConfig, LabeledExample, LossConfig
from agenda_nlu.training_loop import LoopConfig, ValidationExample, train_from_scratch
from agenda_nlu.training_step import TrainingStepConfig


class InferenceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tokenizer = build_from_train(["mañana reunión"], VocabularyConfig("word", "<pad>", "<unk>", (), 1, 20))
        size = len(cls.tokenizer.vocabulary)
        model = ModelConfig(size, 0, 2, 3, 4, 3, 1, 0.1)
        batch = BatchConfig(size, 0, 2, 3, 8, 2)
        config = LoopConfig(7, 1, 1, 1, 0.01, 0.0, TrainingStepConfig(LossConfig(1, 1), 1, True))
        cls.model = train_from_scratch("bigru", model, batch, config,
                                      [LabeledExample("train", (2,), 0, (0,))],
                                      [ValidationExample("validation", (3,), 1, (0,))]).model
        cls.labels = {"O": 0, "B-fecha": 1, "I-fecha": 2}

    def set_prediction(self, index):
        with torch.no_grad():
            self.model.tag_head.weight.zero_()
            self.model.tag_head.bias.zero_()
            self.model.tag_head.bias[index] = 10

    def test_batch_logits_original_offsets_and_mode_restoration(self):
        self.set_prediction(1)
        self.model.train()
        self.model.encoder.eval()
        results = infer_batch(self.model, self.tokenizer, ["mañana reunión", " ¡mañana!"], self.labels,
                              max_batch_size=2, max_sequence_length=4)
        self.assertEqual(results[0].spans, (EntitySpan(0, 6, "fecha"), EntitySpan(7, 14, "fecha")))
        self.assertEqual(results[1].spans, (EntitySpan(1, 2, "fecha"), EntitySpan(2, 8, "fecha"),
                                           EntitySpan(8, 9, "fecha")))
        self.assertEqual(tuple(results[0].intention_logits.shape), (2,))
        self.assertEqual(tuple(results[1].tag_logits.shape), (3, 3))
        self.assertFalse(results[0].tag_logits.requires_grad)
        self.assertTrue(self.model.training)
        self.assertFalse(self.model.encoder.training)

    def test_invalid_bio_and_catalog_fail_closed(self):
        self.set_prediction(2)
        self.model.train()
        with self.assertRaises(ValueError):
            infer_batch(self.model, self.tokenizer, ["mañana"], self.labels, max_batch_size=1, max_sequence_length=4)
        self.assertTrue(self.model.training)
        with self.assertRaises(ValueError):
            infer_batch(self.model, self.tokenizer, ["mañana"], {"O": 0, "bad": 1, "I-fecha": 2},
                        max_batch_size=1, max_sequence_length=4)

    def test_rejects_empty_and_overlong_input(self):
        for text in (" ", "mañana reunión mañana"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                infer_batch(self.model, self.tokenizer, [text], self.labels, max_batch_size=1, max_sequence_length=2)


if __name__ == "__main__":
    unittest.main()
