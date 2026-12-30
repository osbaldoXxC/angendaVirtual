import unittest
from agenda_nlu.synthetic_context_experiment import make_examples, validate_partitions, ENTITY_TYPES, INTENTS, SEEDS
from agenda_nlu.tokenizers import VocabularyConfig, build_from_train


class ContextSyntheticTest(unittest.TestCase):
    def test_sizes_groups_values_and_entity_offsets(self):
        rows = make_examples()
        self.assertEqual(rows, make_examples())
        groups = validate_partitions(rows)
        self.assertEqual(len(set(SEEDS)), 5)
        for split, minimum in (("train", 600), ("validation", 100), ("test", 100)):
            selected = [r for r in rows if r.split == split]
            self.assertGreaterEqual(len(selected), minimum)
            self.assertEqual({r.intent for r in selected}, set(INTENTS))
            self.assertEqual({r.entity.entity_type for r in selected if r.entity}, set(ENTITY_TYPES))
            self.assertTrue(groups[split])
            self.assertTrue(any(r.entity is None for r in selected))
            for row in selected:
                if row.entity:
                    self.assertEqual(row.text[row.entity.start:row.entity.end], row.value)

    def test_word_vocabulary_uses_train_only(self):
        rows = make_examples()
        tokenizer = build_from_train((r.text for r in rows if r.split == "train"),
                                     VocabularyConfig("word", "<pad>", "<unk>", (), 1, 512))
        self.assertNotIn("cordova", tokenizer.vocabulary)
        self.assertEqual(tokenizer.encode("cordova")[0].token_id, tokenizer.unknown_id)
