import json
import unittest
from copy import deepcopy

from agenda_nlu.curation import checked
from agenda_nlu.lexical_data import VERSION, extend


class LexicalDataTests(unittest.TestCase):
    def test_generation_and_idempotence(self):
        rows = [dict(id='valid', group='valid', text='texto de validación', split='validation',
                     intent='QUERY_EVENTS', entities=[], reviewed_by_human=False)]
        original = deepcopy(rows)
        output, summary = extend(rows, [])
        self.assertEqual(rows, original)
        self.assertEqual(output[0], original[0])
        self.assertGreaterEqual(summary['generated'], 320)
        self.assertEqual(len(output) - 1, summary['generated'])
        self.assertTrue(all(r['source'] == VERSION and r['split'] == 'train' for r in output[1:]))
        self.assertTrue(all(not r['entities'] for r in output[1:] if r['intent'] == 'OUT_OF_SCOPE'))
        for row in output[1:]:
            checked(row)
        again, repeat = extend(output, [])
        self.assertEqual(repeat['generated'], 0)
        self.assertEqual(again, output)
        json.dumps(summary)

    def test_family_protection_and_varied_pairings(self):
        output, summary = extend([], ['¿Cuándo tengo mi entrevista escolar?'])
        self.assertGreaterEqual(summary['skipped_families'], 1)
        self.assertFalse(any(r['text'].startswith('¿Cuándo tengo ') for r in output))
        pairs = [(next(e['value'] for e in r['entities'] if e['label'] == 'EVENT_TITLE'),
                  next(e['value'] for e in r['entities'] if e['label'] == 'DATE'))
                 for r in output if r['intent'] == 'CREATE_EVENT'
                 and {'EVENT_TITLE', 'DATE'} <= {e['label'] for e in r['entities']}]
        dates = {date for title, date in pairs if title == 'revisión'}
        self.assertGreater(len(dates), 1)


if __name__ == '__main__':
    unittest.main()
