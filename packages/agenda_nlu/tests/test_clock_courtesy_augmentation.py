from copy import deepcopy
import unittest

from agenda_nlu.clock_courtesy_augmentation import generate, isolated
from agenda_nlu.training_clock_revision import validate_bio


class ClockCourtesyAugmentationTests(unittest.TestCase):
    def test_literal_bio_and_reproducibility(self):
        rows = generate()
        self.assertEqual(rows, generate())
        self.assertEqual(len(rows), 96)
        self.assertEqual(len({r['group'] for r in rows}), 8)
        for row in rows:
            self.assertEqual(row['split'], 'train')
            self.assertFalse(row['reviewed_by_human'])
            validate_bio(row)
            time = next(e for e in row['entities'] if e['label'] == 'TIME')
            self.assertIn('en punto de la', time['value'])
            self.assertTrue(all(row['text'][e['start']:e['end']] == e['value'] for e in row['entities']))
            self.assertTrue(all('gracias' not in e['value'] and 'por favor' not in e['value'] for e in row['entities']))

    def test_collision_blocks_family(self):
        rows = generate()
        row = rows[0]
        index = {'protected': {'group': 'protected', 'split': 'holdout', 'text_sha256': row['text_sha256']}}
        result = isolated(rows, [], index)
        self.assertNotIn(row['group'], {r['group'] for r in result})
        self.assertEqual(len(result), 84)
        bad = deepcopy(row); bad['text_sha256'] = 'bad'
        with self.assertRaises(ValueError):
            isolated([bad], [], {})
