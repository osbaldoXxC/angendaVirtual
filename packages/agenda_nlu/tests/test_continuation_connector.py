import unittest
from pathlib import Path

from agenda_nlu.experimental_cli import _segments, preview_text
from agenda_nlu.scope_policy import REFUSAL, rejects_request
from agenda_nlu.text_turn import _interpret


def infer(_path, _text):
    return {'status': 'experimental_candidate', 'intent': 'QUERY_EVENTS', 'entities': []}


class ContinuationConnectorTest(unittest.TestCase):
    def test_offsets_and_integral_turn(self):
        first = 'Consulta mis citas de hoy'
        second = 'consulta mis citas de mañana'
        for gap in (' a continuación ', ' y a continuación ', ', a continuación, ',
                    '; y a continuación, ', '; a continuación '):
            with self.subTest(gap=gap):
                text = first + gap + second
                spans = _segments(text)
                self.assertEqual([text[a:b] for a, b in spans], [first, second])
                result = _interpret(text, Path('unused'), infer)
                self.assertEqual(result['status'], 'multiple')
                self.assertEqual([(s['start'], s['end']) for s in result['steps']], spans)

    def test_quotes_references_negation_and_limit(self):
        quoted = 'Consulta la cita «📅 a continuación consulta mañana»'
        self.assertEqual(_segments(quoted), [(0, len(quoted))])
        self.assertEqual(len(_segments('Consulta mis citas a continuación de la reunión')), 1)
        dependent = preview_text('Consulta mis citas hoy a continuación consulta esa cita', Path('unused'), infer=infer)
        self.assertEqual(dependent.steps[1].status, 'clarification_required')
        negative = preview_text('Consulta mis citas hoy y a continuación no canceles la cita', Path('unused'), infer=infer)
        self.assertEqual(negative.steps[1].status, 'clarification_required')
        text = ' a continuación '.join(['consulta mis citas hoy'] * 6)
        self.assertEqual(_interpret(text, Path('unused'), infer)['status'], 'split_required')

    def test_mixed_external_requests_are_refused_whole(self):
        for gap in (' a continuación ', ' y a continuación ', ', a continuación, ', '; y a continuación, '):
            for external in ('compra una pizza', 'ejecuta SQL', 'qué es la fotosíntesis'):
                with self.subTest(gap=gap, external=external):
                    text = 'Consulta mis citas hoy' + gap + external
                    self.assertTrue(rejects_request(text))
                    self.assertEqual(_interpret(text, Path('unused'), infer),
                                     {'status': 'unsupported', 'questions': [REFUSAL]})
        self.assertFalse(rejects_request('Consulta la cita «a continuación compra una pizza»'))
