import unittest

import torch
from torch.nn import functional as F

from agenda_nlu.training_loss import joint_intent_bio_loss


class RejectionLossTest(unittest.TestCase):
    def test_mixed_batch_keeps_weighted_intents_and_only_supervised_bio_tokens(self):
        names = ("CREATE_EVENT", "OUT_OF_SCOPE", "QUERY_EVENTS")
        intent_logits = torch.tensor([[1., 0., 0.], [0., 0., 1.], [1., 0., 1.]], requires_grad=True)
        bio_logits = torch.zeros((3, 3, 2), requires_grad=True)
        intent_targets = torch.tensor([0, 1, 2])
        bio_targets = torch.tensor([[1, 0, -100], [0, 0, 0], [0, -100, -100]])
        weights = torch.tensor([1., 5., 2.])
        loss = joint_intent_bio_loss(
            intent_logits, bio_logits, intent_targets, bio_targets, names, intent_weights=weights,
        )

        supervised = torch.tensor([[True, True, False], [False, False, False], [True, False, False]])
        expected_intent = F.cross_entropy(intent_logits, intent_targets, weight=weights)
        expected_bio = F.cross_entropy(bio_logits[supervised], bio_targets[supervised])
        torch.testing.assert_close(loss, expected_intent + expected_bio)
        intent_gradient, = torch.autograd.grad(expected_intent, intent_logits)
        loss.backward()
        torch.testing.assert_close(intent_logits.grad, intent_gradient)
        self.assertTrue((bio_logits.grad[supervised] != 0).all().item())
        self.assertTrue((bio_logits.grad[~supervised] == 0).all().item())

    def test_rejection_only_batch_leaves_bio_head_untouched_by_adamw(self):
        names = ("OUT_OF_SCOPE", "CREATE_EVENT")
        intent_logits = torch.nn.Parameter(torch.zeros((2, 2)))
        bio_head = torch.nn.Linear(2, 2)
        optimizer = torch.optim.AdamW([intent_logits, *bio_head.parameters()])
        intent_targets = torch.zeros(2, dtype=torch.long)
        bio_targets = torch.zeros((2, 2), dtype=torch.long)
        bio_logits = bio_head(torch.ones((2, 2, 2)))
        before = [parameter.detach().clone() for parameter in bio_head.parameters()]
        loss = joint_intent_bio_loss(intent_logits, bio_logits, intent_targets, bio_targets, names)

        self.assertTrue(torch.isfinite(loss).item())
        torch.testing.assert_close(loss, F.cross_entropy(intent_logits, intent_targets))
        loss.backward()
        optimizer.step()
        self.assertTrue((intent_logits.grad != 0).all().item())
        for parameter, original in zip(bio_head.parameters(), before):
            self.assertIsNone(parameter.grad)
            torch.testing.assert_close(parameter, original, rtol=0, atol=0)

    def test_catalog_without_rejection_keeps_all_unpadded_bio_tokens(self):
        names = ("CREATE_EVENT", "QUERY_EVENTS")
        intent_logits = torch.zeros((2, 2))
        bio_logits = torch.tensor([[[0., 1.], [1., 0.]], [[4., 0.], [0., 1.]]])
        intent_targets = torch.tensor([0, 1])
        bio_targets = torch.tensor([[1, -100], [1, 0]])
        expected = F.cross_entropy(intent_logits, intent_targets) + F.cross_entropy(
            bio_logits.flatten(0, 1), bio_targets.flatten(), ignore_index=-100,
        )
        torch.testing.assert_close(
            joint_intent_bio_loss(intent_logits, bio_logits, intent_targets, bio_targets, names), expected,
        )
