import unittest
import torch
from agenda_nlu.models import ModelConfig, create_model
from agenda_nlu.slot_inference import infer_slot_candidates
from agenda_nlu.tokenizers import VocabularyConfig, build_from_train


class SlotInferenceTest(unittest.TestCase):
    def setUp(self):
        self.tokenizer = build_from_train(["Ana y Ana"], VocabularyConfig("word", "<pad>", "<unk>", (), 1, 10))
        self.model = create_model("bigru", ModelConfig(len(self.tokenizer.vocabulary), 0, 1, 3, 4, 3, 1, 0))
        self.tags = {"O": 0, "B-persona": 1, "I-persona": 2}
        with torch.no_grad():
            self.model.tag_head.weight.zero_()
            self.model.tag_head.bias.copy_(torch.tensor([0.0, 3.0, 0.0]))

    def run_slots(self, mapping):
        return infer_slot_candidates(self.model, self.tokenizer, ["Ana Ana"], {"ASSIGN_EVENT": 0},
                                     self.tags, mapping, max_batch_size=2, max_sequence_length=4)[0]

    def test_multiple_mentions_are_preserved_without_acceptance(self):
        result = self.run_slots({"persona": "ASSIGNEE"})
        self.assertEqual(result.status, "policy_required")
        self.assertEqual(result.intent, "ASSIGN_EVENT")
        self.assertEqual(result.entities["ASSIGNEE"], ("Ana", "Ana"))
        self.assertEqual([(item.start, item.end) for item in result.mentions], [(0, 3), (4, 7)])
        self.assertIsNone(result.rejection_reason)

    def test_unmapped_and_invalid_bio_reject_without_partial_slots(self):
        result = self.run_slots({})
        self.assertEqual((result.status, result.rejection_reason), ("rejected", "unmapped_entity"))
        self.assertFalse(result.entities)
        with torch.no_grad():
            self.model.tag_head.bias.copy_(torch.tensor([0.0, 0.0, 3.0]))
        result = self.run_slots({"persona": "ASSIGNEE"})
        self.assertEqual((result.status, result.rejection_reason), ("rejected", "invalid_bio"))
        self.assertIsNone(result.intent)
        self.assertEqual(result.mentions, ())
