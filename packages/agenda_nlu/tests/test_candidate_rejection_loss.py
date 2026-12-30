from dataclasses import replace
import unittest
from unittest.mock import patch

import torch
from torch.nn import functional as F

from agenda_nlu.candidate_dataset import CandidateAnnotation, CandidateDataset
from agenda_nlu.candidate_features import prepare_candidate_features
from agenda_nlu.candidate_training import train_candidate
from agenda_nlu.grouped_split import SplitAssignments
from agenda_nlu.models import ModelConfig, ModelOutput
from agenda_nlu.tokenizers import VocabularyConfig
from agenda_nlu.training_components import (BatchConfig, LabeledExample, LossConfig,
                                             collate_train, multitask_cross_entropy)
from agenda_nlu.training_loop import LoopConfig, ValidationExample, train_from_scratch
from agenda_nlu.training_step import TrainingStepConfig, train_step


class CandidateRejectionLossTest(unittest.TestCase):
    def test_rejection_cannot_move_tag_head_with_optimizer_history(self):
        class Toy(torch.nn.Module):
            def __init__(self):
                super().__init__()
                self.intent = torch.nn.Parameter(torch.tensor([[.5,.2]]))
                self.tags = torch.nn.Parameter(torch.tensor([[[.6,.3]]]))
            def forward(self, tokens, mask):
                return ModelOutput(self.intent,self.tags,mask)
        model = Toy()
        optimizer = torch.optim.AdamW(model.parameters(),lr=.01,weight_decay=.1)
        step = TrainingStepConfig(LossConfig(1,1,0),1.,False)
        def update(label):
            example = LabeledExample("train",(1,),label,(0,))
            batch = collate_train([example],BatchConfig(2,0,2,2,2,1))
            train_step(model,optimizer,batch,step)
        update(1)
        before = model.tags.detach().clone()
        update(0)
        self.assertIsNone(model.tags.grad)
        self.assertTrue(torch.equal(before,model.tags))

    def test_mixed_batch_masks_only_rejection_bio_and_keeps_intent(self):
        batch = collate_train([LabeledExample('train', (1, 2), 1, (0, 1)),
                               LabeledExample('train', (3,), 0, (0,))],
                              BatchConfig(4, 0, 2, 2, 4, 2))
        intents = torch.tensor([[0.2, 0.8], [0.6, -0.2]], requires_grad=True)
        tags = torch.tensor([[[0.1, 0.9], [0.8, 0.2]], [[1.0, -1.0], [0.0, 0.0]]], requires_grad=True)
        result = multitask_cross_entropy(ModelOutput(intents, tags, batch.token_mask), batch, LossConfig(1, 1, 0))
        torch.testing.assert_close(result.intention, F.cross_entropy(intents, batch.intention_ids))
        torch.testing.assert_close(result.tags, F.cross_entropy(tags[0], batch.tag_ids[0]))
        result.total.backward()
        self.assertGreater(intents.grad[1].abs().sum().item(), 0)
        self.assertEqual(tags.grad[1].abs().sum().item(), 0)
        self.assertGreater(tags.grad[0].abs().sum().item(), 0)

    def test_rejection_only_is_finite_and_backpropagates_intent(self):
        batch = collate_train([LabeledExample('train', (1,), 0, (0,))], BatchConfig(2, 0, 2, 2, 2, 1))
        intents = torch.tensor([[0.3, -0.2]], requires_grad=True)
        tags = torch.tensor([[[0.5, -0.5]]], requires_grad=True)
        result = multitask_cross_entropy(ModelOutput(intents, tags, batch.token_mask), batch, LossConfig(1, 1, 0))
        self.assertTrue(torch.isfinite(result.total).item())
        self.assertEqual(result.tags.item(), 0)
        result.total.backward()
        self.assertGreater(intents.grad.abs().sum().item(), 0)
        self.assertIsNone(tags.grad)
        with self.assertRaises(ValueError):
            multitask_cross_entropy(ModelOutput(intents, tags, batch.token_mask), batch, LossConfig(1, 1, 2))

    def test_catalog_identity_propagates_without_remapping(self):
        assignments = {'a': 'train', 'b': 'validation'}
        splits = SplitAssignments(assignments, {'a': 'a', 'b': 'b'}, {}, 'frozen-input')
        annotations = {'a': CandidateAnnotation('a', 'compra pan', 'OUT_OF_SCOPE', (), 'test'),
                       'b': CandidateAnnotation('b', 'ver cita', 'QUERY_EVENTS', (), 'test')}
        features = prepare_candidate_features(CandidateDataset(annotations, splits),
            VocabularyConfig('word', '<pad>', '<unk>', (), 1, 10),
            {'QUERY_EVENTS': 0, 'OUT_OF_SCOPE': 1}, {'O': 0}, max_sequence_length=4)
        self.assertEqual(features.rejection_intent_id, 1)
        size = len(features.tokenizer.vocabulary)
        model = ModelConfig(size, 0, 2, 1, 4, 3, 1, 0.0)
        batch = BatchConfig(size, 0, 2, 1, 4, 2)
        config = LoopConfig(1, 1, 1, 1, 0.01, 0.0, TrainingStepConfig(LossConfig(1, 1), 1, True))
        with patch('agenda_nlu.candidate_training.train_from_scratch') as train:
            train_candidate('bigru', model, batch, config, features, splits, train_ids=['a'], validation_ids=['b'])
            args = train.call_args.args
            self.assertEqual(args[3].step.loss.rejection_intent_id, 1)
            self.assertEqual(args[4][0].intention_id, 1)
            self.assertEqual(args[5][0].intention_id, 0)
            self.assertIsNone(config.step.loss.rejection_intent_id)
            with self.assertRaises(ValueError):
                train_candidate('bigru', model, batch, config, replace(features, rejection_intent_id=2), splits,
                                train_ids=['a'], validation_ids=['b'])

    def test_validation_weighting_uses_only_supervised_tokens(self):
        model = ModelConfig(5, 0, 2, 2, 4, 3, 1, 0.0)
        batch = BatchConfig(5, 0, 2, 2, 4, 3)
        step = TrainingStepConfig(LossConfig(1, 1, 0), 1, True)
        training = [LabeledExample('train', (1,), 1, (1,))]
        validation = [ValidationExample('validation', (1,), 1, (1,)),
                      ValidationExample('validation', (2, 3, 4), 0, (0, 0, 0))]
        with patch('agenda_nlu.training_loop.train_step') as train_step:
            train_step.return_value.loss = torch.tensor(0.0)
            def run(rows, batch_size):
                config = LoopConfig(7, 1, batch_size, 1, 0.01, 0.0, step)
                return train_from_scratch('bigru', model, batch, config, training, rows).history[0].validation_loss
            self.assertAlmostEqual(run(validation, 1), run(validation, 2), places=6)
            self.assertTrue(torch.isfinite(torch.tensor(run(validation[1:], 1))).item())


if __name__ == '__main__':
    unittest.main()
