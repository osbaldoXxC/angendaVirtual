import unittest
from pathlib import Path
from unittest.mock import Mock

from agenda_nlu.text_turn import _interpret


class BatchQuotedReferenceTest(unittest.TestCase):
    def test_batch_quoted_reference_is_literal_title(self):
        for title, quoted in [('esa cita', '«esa cita»'), ('esa propuesta', '“esa propuesta”'),
                              ('la misma', '"la misma"')]:
            with self.subTest(title=title):
                segment = f'consulta mis citas mañana con el título {quoted}'
                text = f'Consulta mis citas hoy; {segment}'
                result = _interpret(text, Path('fixture'),
                                    lambda *_: {'status': 'experimental_candidate', 'intent': 'QUERY_EVENTS'})

                self.assertEqual(result['status'], 'multiple')
                self.assertEqual(len(result['steps']), 2)
                step = result['steps'][1]
                self.assertEqual(text[step['start']:step['end']], segment)
                self.assertEqual(step['result']['candidate']['titleText'], title)

    def test_reference_outside_title_requires_clarification_before_inference(self):
        for segment in ('cancela esa cita', 'cancela esa propuesta',
                        'consulta mis citas mañana con el título «esa cita» y cancela la anterior'):
            with self.subTest(segment=segment):
                infer = Mock()
                result = _interpret(f'Consulta mis citas hoy; {segment}', Path('fixture'), infer)

                self.assertEqual(result, {'status': 'clarification_required',
                                         'questions': ['¿A qué cita o propuesta se refiere cada instrucción?']})
                infer.assert_not_called()

    def test_quoted_title_does_not_bypass_scope_refusal(self):
        text = 'Consulta mis citas hoy con el título «esa cita»; dime el clima'
        infer = Mock()
        result = _interpret(text, Path('fixture'), infer)

        self.assertEqual(result['status'], 'unsupported')
        self.assertNotIn('steps', result)
        infer.assert_not_called()
