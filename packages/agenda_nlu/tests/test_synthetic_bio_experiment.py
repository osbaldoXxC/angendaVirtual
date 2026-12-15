import unittest
import torch
from agenda_nlu.synthetic_bio_experiment import SEEDS, VALUES, constrained_bio, make_examples

class SyntheticBioTest(unittest.TestCase):
    def test_viterbi_finds_best_valid_sequence(self):
        logits = torch.tensor([[0., 2., 9., 0., 0.], [0., 0., 9., 0., 0.]])
        self.assertEqual(constrained_bio(logits), [1, 2])
        with self.assertRaises(ValueError):
            constrained_bio(torch.tensor([[0., float('nan'), 0., 0., 0.]]))

    def test_groups_values_and_text_are_disjoint(self):
        rows = make_examples()
        self.assertEqual(len(SEEDS), len(set(SEEDS)))
        self.assertEqual(len(rows), len({x.text for x in rows}))
        groups = {}
        for row in rows:
            groups.setdefault(row.group, set()).add(row.split)
        self.assertTrue(all(len(splits) == 1 for splits in groups.values()))
        values = [{value for _, value in VALUES[split] if value} for split in ('train', 'validation', 'test')]
        self.assertFalse(values[0] & values[1] or values[0] & values[2] or values[1] & values[2])
