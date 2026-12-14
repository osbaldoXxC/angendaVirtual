from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from agenda_nlu.quoted_diagnostics import cases, measure
from agenda_nlu.scope_policy import REFUSAL


class QuotedDiagnosticsTest(TestCase):
    def test_pairs_and_negative_coverage(self):
        rows = cases()
        positive = [row for row in rows if 'title' in row]
        for title in {row['title'] for row in positive}:
            self.assertEqual({row['intent'] for row in positive if row['title'] == title},
                             {'CANCEL_EVENT', 'COMPLETE_EVENT'})
            for noun in ('la cita', 'mi cita', 'la reunión', 'mi reunión'):
                for intent in ('CANCEL_EVENT', 'COMPLETE_EVENT'):
                    self.assertEqual(sum(r['title'] == title and r['intent'] == intent
                                         and f' {noun} ' in r['text'] for r in positive), 4)
        self.assertEqual({r['group'] for r in rows if 'title' not in r},
                         {'missing_title', 'negation', 'external'})

    def test_exact_metrics_and_negative_candidate(self):
        rows = [dict(group='positive', text='a', intent='CANCEL_EVENT', title='X'),
                dict(group='missing_title', text='b'),
                dict(group='external', text='c', intent='OUT_OF_SCOPE')]
        def infer(directory, text):
            return {'status': 'experimental_candidate', 'intent':
                    'OUT_OF_SCOPE' if text == 'c' else 'CANCEL_EVENT'}
        results = iter([{'status': 'candidate', 'candidate': {'intent': 'CANCEL_EVENT', 'title': 'X'}},
                        {'status': 'candidate', 'candidate': {}},
                        {'status': 'unsupported', 'questions': [REFUSAL]}])
        with patch('agenda_nlu.quoted_diagnostics._interpret', side_effect=lambda *a, **k: next(results)):
            groups = measure(rows, Path('.'), infer)
        self.assertEqual(groups['positive']['candidate_exact'], 1)
        self.assertEqual(groups['positive']['intent_correct'], 1)
        self.assertEqual(groups['missing_title']['false_candidates'], 1)
        self.assertEqual(groups['external']['exact_rejection'], 1)
