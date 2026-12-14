import json
import unittest
from unittest.mock import patch

from agenda_nlu import colloquial_probes as panel
from agenda_nlu.curation import checked


class ColloquialProbesTest(unittest.TestCase):
    def test_records_have_valid_unique_literal_spans(self):
        rows = panel.probes([])
        self.assertEqual(len(rows), 36)
        self.assertTrue({'QUERY_EVENTS', 'CHECK_AVAILABILITY', 'CREATE_EVENT', 'UPDATE_EVENT',
                         'RESCHEDULE_EVENT', 'PROVIDE_INFORMATION', 'REJECT_ACTION', 'OUT_OF_SCOPE'}
                        <= {row['intent'] for row in rows})
        for row in rows:
            checked(dict(row, split='validation'))
            for entity in row['entities']:
                self.assertEqual(row['text'][entity['start']:entity['end']], entity['value'])
        rows[0]['entities'].clear()
        self.assertNotEqual(rows, panel.probes([]))

    def test_guards_and_bad_mentions_fail_closed(self):
        with self.assertRaises(ValueError):
            panel.probes([{'text': '  ' + panel.CASES[0][1].upper() + '  '}])
        with patch.object(panel, 'CASES', panel.CASES + (panel.CASES[0],)):
            with self.assertRaises(ValueError):
                panel.probes([])
        with patch.object(panel, 'CASES', (('CREATE_EVENT', 'una frase', (('TIME', 'na'),)),)):
            with self.assertRaises(ValueError):
                panel.probes([])

    def test_reserved_full_turns_and_segments(self):
        reserved = panel.texts()
        self.assertTrue({row['text'] for row in panel.probes([])} <= set(reserved))
        for _, text, _, _ in panel.BATCHES:
            self.assertIn(text, reserved)
        self.assertIn('Consulta mis citas hoy', reserved)
        for reply, _ in panel.REPLIES:
            self.assertIn(reply, reserved)

    def test_evaluation_counts_and_rejection_without_crf(self):
        rows = {row['text']: row for row in panel.probes([])}

        def predict(_, text):
            row = rows.get(text)
            if row is None:
                return {'status': 'unavailable'}
            result = {'status': 'experimental_candidate', 'intent': row['intent'],
                      'entities': [dict(label=e['label'], text=e['value'], start=e['start'], end=e['end'])
                                   for e in row['entities']]}
            if row['intent'] != 'OUT_OF_SCOPE':
                result['entity_source'] = 'crf'
            return result

        report = panel.evaluate(None, predict)
        json.dumps(report)
        self.assertEqual(report['single']['intent_passed'], 36)
        self.assertEqual(report['single']['spans_passed'], 36)
        self.assertEqual(report['batches']['total'], len(panel.BATCHES))
        self.assertEqual(report['context']['total'], len(panel.REPLIES))
        self.assertFalse(report['independent_evaluation'])
        self.assertFalse(report['activated'])
        with self.assertRaises(TypeError):
            panel.evaluate(None, None)


if __name__ == '__main__':
    unittest.main()
