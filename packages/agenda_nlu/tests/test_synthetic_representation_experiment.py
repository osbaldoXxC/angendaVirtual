import unittest
from agenda_nlu.synthetic_representation_experiment import make_examples, INTENTS, ENTITIES, SEEDS
from agenda_nlu.tokenizers import VocabularyConfig, build_from_train


class SyntheticRepresentationTest(unittest.TestCase):
    def test_groups_classes_entities_and_no_entity(self):
        rows = make_examples()
        self.assertEqual(rows, make_examples())
        self.assertEqual(len(set(x.text for x in rows)), len(rows))
        self.assertEqual(len(set(SEEDS)), 5)
        groups = {}
        for row in rows:
            groups.setdefault(row.group, set()).add(row.split)
        self.assertTrue(all(len(s) == 1 for s in groups.values()))
        for split in ("train", "validation", "test"):
            samples = [r for r in rows if r.split == split]
            self.assertEqual({r.intent for r in samples}, set(INTENTS))
            self.assertEqual({r.span.entity_type for r in samples if r.span}, set(ENTITIES))
            self.assertTrue(any(r.span is None for r in samples))

    def test_character_vocabulary_fitted_on_train(self):
        rows = make_examples()
        tokenizer = build_from_train((r.text for r in rows if r.split == "train"),
                                     VocabularyConfig("character", "<pad>", "<unk>", (), 1, 128))
        self.assertNotIn("ñ", tokenizer.vocabulary)
        self.assertEqual(tokenizer.encode("ñ")[0].token_id, tokenizer.unknown_id)
