import unittest
from unittest.mock import patch

from agenda_nlu.curation import checked
from agenda_nlu.frame_probes import CASES, probes
from agenda_nlu.pilot import annotate
from agenda_nlu.weak_labels import CATALOG


class FrameProbesTest(unittest.TestCase):
    def test_records_are_valid_independent_diagnostics(self):
        rows = probes([])
        self.assertGreaterEqual(len(rows), 20)
        self.assertEqual({r['intent'] for r in rows}, {
            'CREATE_EVENT', 'UPDATE_EVENT', 'RESCHEDULE_EVENT', 'QUERY_EVENTS', 'CHECK_AVAILABILITY'})
        labels = {e['label'] for r in rows for e in r['entities']}
        self.assertTrue({'EVENT_TITLE', 'EVENT_REFERENCE', 'DATE', 'TIME', 'END_TIME', 'LOCATION'} <= labels)
        for row in rows:
            self.assertEqual(set(row), {'text', 'intent', 'entities'})
            checked(dict(row, split='validation'))
            _, bio = annotate(row['text'], row['entities'], CATALOG)
            self.assertEqual(sum(tag.startswith('B-') for _, _, tag in bio), len(row['entities']))
            for entity in row['entities']:
                self.assertEqual(row['text'][entity['start']:entity['end']], entity['value'])
            roles = {e['label'] for e in row['entities']}
            if row['intent'] == 'CREATE_EVENT':
                self.assertIn('EVENT_TITLE', roles)
                self.assertNotIn('EVENT_REFERENCE', roles)
            if row['intent'] in ('UPDATE_EVENT', 'RESCHEDULE_EVENT', 'QUERY_EVENTS'):
                self.assertIn('EVENT_REFERENCE', roles)
                self.assertNotIn('EVENT_TITLE', roles)

    def test_normalized_guard_and_duplicate_rejected(self):
        text = CASES[0][1]
        with self.assertRaises(ValueError):
            probes([{'text': '  ' + text.upper().replace(' ', '  ') + '  '}])
        with patch('agenda_nlu.frame_probes.CASES', CASES + (CASES[0],)):
            with self.assertRaises(ValueError):
                probes([])

    def test_invalid_spans_and_labels_rejected(self):
        for mentions in [(('TIME', 'inexistente'),), (('NOT_A_LABEL', 'ocho'),),
                         (('TIME', 'a'),), (('TIME', 'och'),)]:
            with self.subTest(mentions=mentions), patch('agenda_nlu.frame_probes.CASES',
                    (('CREATE_EVENT', CASES[0][1], mentions),)):
                with self.assertRaises(ValueError):
                    probes([])

    def test_results_are_fresh(self):
        first = probes([])
        first[0]['entities'][0]['value'] = 'alterado'
        self.assertNotEqual(first, probes([]))


if __name__ == '__main__':
    unittest.main()
