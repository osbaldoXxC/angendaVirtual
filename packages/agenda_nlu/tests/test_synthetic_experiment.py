import unittest
from agenda_nlu.synthetic_experiment import SEEDS, TEMPLATES, synthetic_examples
from agenda_nlu.tokenizers import VocabularyConfig, build_from_train


class SyntheticExperimentTest(unittest.TestCase):
    def test_groups_disjoint_intents_present_and_train_only_vocabulary(self):
        rows = synthetic_examples()
        self.assertEqual(len(SEEDS), 5)
        self.assertEqual(len(set(SEEDS)), 5)
        self.assertEqual(len({row.text for row in rows}), len(rows))
        for split in ("train", "validation", "test"):
            self.assertEqual({row.intent for row in rows if row.split == split}, set(TEMPLATES))
        assigned = {}
        for row in rows:
            assigned.setdefault(row.group, set()).add(row.split)
        self.assertTrue(all(len(splits) == 1 for splits in assigned.values()))
        tokenizer = build_from_train((row.text for row in rows if row.split == "train"),
                                     VocabularyConfig("word", "<pad>", "<unk>", (), 1, 128))
        for row in rows:
            if row.split != "train":
                self.assertEqual(tokenizer.encode(row.text)[0].token_id, tokenizer.unknown_id)

    def test_generation_is_deterministic(self):
        self.assertEqual(synthetic_examples(), synthetic_examples())
