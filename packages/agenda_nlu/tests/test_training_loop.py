import unittest

import torch

from agenda_nlu.models import ModelConfig
from agenda_nlu.training_components import BatchConfig, LabeledExample, LossConfig
from agenda_nlu.training_loop import LoopConfig, ValidationExample, train_from_scratch
from agenda_nlu.training_step import TrainingStepConfig


class TrainingLoopTest(unittest.TestCase):
    def setUp(self):
        self.model = ModelConfig(8, 0, 2, 2, 4, 3, 1, 0.2)
        self.batch = BatchConfig(8, 0, 2, 2, 5, 4)
        self.config = LoopConfig(123, 3, 2, 2, 0.01, 0.0,
                                 TrainingStepConfig(LossConfig(1.0, 1.0), 1.0, True))
        self.train = [LabeledExample("train", (1, 2), 0, (0, 1)),
                      LabeledExample("train", (3,), 1, (1,)),
                      LabeledExample("train", (2, 3), 1, (0, 1))]
        self.validation = [ValidationExample("validation", (4, 2), 0, (1, 0))]

    def run_training(self):
        return train_from_scratch("bigru", self.model, self.batch, self.config,
                                  self.train, self.validation)

    def test_repeatable_and_restores_rng(self):
        torch.manual_seed(987)
        before = torch.random.get_rng_state().clone()
        first = self.run_training()
        self.assertTrue(torch.equal(before, torch.random.get_rng_state()))
        second = self.run_training()
        self.assertEqual(first.history, second.history)
        self.assertEqual(first.best_epoch, second.best_epoch)
        self.assertEqual(first.best_epoch, min(first.history, key=lambda x: x.validation_loss).epoch)
        self.assertFalse(first.model.training)
        for name, tensor in first.model.state_dict().items():
            self.assertTrue(torch.equal(tensor, second.model.state_dict()[name]))

    def test_rejects_wrong_splits_before_training(self):
        with self.assertRaises(ValueError):
            train_from_scratch("bigru", self.model, self.batch, self.config,
                               self.train, [self.train[0]])
        with self.assertRaises(ValueError):
            train_from_scratch("bigru", self.model, self.batch, self.config,
                               [LabeledExample("test", (1,), 0, (0,))], self.validation)


if __name__ == "__main__":
    unittest.main()
