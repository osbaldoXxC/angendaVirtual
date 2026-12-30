import unittest
from pathlib import Path
from agenda_nlu.experimental_cli import preview_text, preview_ratified_transcript
from agenda_nlu.scope_policy import REFUSAL
from agenda_nlu.temporal_dialogue import TemporalScope
from agenda_nlu.transcription_review import begin_transcript_review, edit_transcript, record_uncertainty_assessment

MODEL = Path('unused')
SCOPE = TemporalScope(*('00000000-0000-0000-0000-000000000001',) * 4)


def model(intent):
    return lambda path, text: {'status':'experimental_candidate', 'intent':intent, 'confidence':.99, 'entities':[]}


class ExperimentalCliTest(unittest.TestCase):
    def test_divergence_negation_and_excess(self):
        self.assertEqual(preview_text('Cancela mañana', MODEL, infer=model('CREATE_EVENT')).status, 'clarification_required')
        self.assertEqual(preview_text('No canceles la cita', MODEL, infer=model('CANCEL_EVENT')).status, 'clarification_required')
        self.assertEqual(preview_text('Haz seis cosas: crea A, crea B, crea C, crea D, crea E y crea F', MODEL, infer=model('CREATE_EVENT')).status, 'split_required')
        self.assertEqual(preview_text('Redacta un poema sobre la luna', MODEL, infer=model('CREATE_EVENT')).status, 'unsupported')

    def test_model_out_of_scope_disagreement_requires_clarification(self):
        text = 'Agenda mi reunión para mañana'
        result = preview_text(text, MODEL, infer=model('OUT_OF_SCOPE'))
        self.assertEqual(result.status, 'clarification_required')
        self.assertEqual(result.intents, ('CREATE_EVENT',))
        self.assertEqual(result.questions, (
            'La interpretación no es inequívoca. ¿Puedes separar o precisar tu solicitud?',
        ))
        batch = preview_text(f'Consulta mi agenda; {text}', MODEL, infer=model('OUT_OF_SCOPE'))
        self.assertEqual(batch.status, 'clarification_required')
        self.assertEqual(batch.steps[1].status, result.status)
        self.assertEqual(batch.steps[1].questions, result.questions)

    def test_model_scope_rejection_without_an_agenda_rule_discards_the_batch(self):
        external = 'sintetiza una novela'

        def infer(path, text):
            intent = 'OUT_OF_SCOPE' if text == external else 'QUERY_EVENTS'
            return model(intent)(path, text)

        for text in (external, f'Consulta mis citas hoy; {external}',
                     f'{external}; consulta mis citas hoy'):
            with self.subTest(text=text):
                result = preview_text(text, MODEL, infer=infer)

                self.assertEqual(result.status, 'unsupported')
                self.assertEqual(result.questions, (REFUSAL,))
                self.assertEqual(result.steps, ())
                self.assertEqual(result.intents, ())

        unverified = preview_text(external, MODEL, infer=model('QUERY_EVENTS'))
        self.assertEqual(unverified.status, 'clarification_required')
        self.assertEqual(unverified.intents, ())

    def test_scope_policy_and_explicit_rule_use_the_literal_refusal(self):
        def deny_inference(*args):
            self.fail('The model must not be called for an explicit out-of-scope request')

        def out_of_scope_rule(text):
            return {'status': 'suggested', 'intents': ['OUT_OF_SCOPE'], 'entities': [], 'flags': []}

        policy = preview_text('Consulta el clima', MODEL, infer=deny_inference)
        rule = preview_text('Solicitud externa ficticia', MODEL, infer=deny_inference, rules=out_of_scope_rule)
        for result in (policy, rule):
            self.assertEqual(result.status, 'unsupported')
            self.assertEqual(result.questions, (
                'No tengo autorización para realizar esa acción y no fui desarrollado para esa función',
            ))

    def test_no_automatic_confirmation(self):
        result = preview_text('Cancela la cita', MODEL, infer=model('CANCEL_EVENT'))
        self.assertEqual(result.status, 'missing_information')
        self.assertTrue(result.questions)
        multi = preview_text('Cancela mañana y crea otra cita', MODEL, infer=model('CANCEL_EVENT'))
        self.assertEqual(multi.status, 'clarification_required')
        self.assertNotIn('confirmas', ' '.join(multi.questions).lower())

    def test_agenda_noun_does_not_add_a_creation_intent(self):
        calls = []

        def infer(path, text):
            calls.append(text)
            intent = 'QUERY_EVENTS' if text.startswith('Consulta') else 'CREATE_EVENT'
            return {'status': 'experimental_candidate', 'intent': intent}

        text = 'Consulta mi agenda; crea una cita mañana'
        result = preview_text(text, MODEL, infer=infer)
        self.assertEqual(result.intents, ('QUERY_EVENTS', 'CREATE_EVENT'))
        self.assertEqual([step.intents for step in result.steps], [('QUERY_EVENTS',), ('CREATE_EVENT',)])
        self.assertEqual(calls, ['Consulta mi agenda', 'crea una cita mañana'])
        query = preview_text('Consulta la agenda mañana', MODEL, infer=infer)
        self.assertEqual(query.status, 'ready')
        self.assertEqual(preview_text('Agenda una cita mañana', MODEL, infer=infer).intents, ('CREATE_EVENT',))

    def test_explicit_segments_offsets_and_dependencies(self):
        calls = []
        def infer(path, text):
            calls.append(text)
            intent = 'CANCEL_EVENT' if text.lower().startswith('cancela') else 'QUERY_EVENTS'
            return {'status':'experimental_candidate', 'intent':intent}
        text = 'Cancela la cita de Ana y Luis; luego consulta mañana'
        result = preview_text(text, MODEL, infer=infer)
        self.assertEqual(len(result.steps), 2)
        self.assertEqual([text[s.start:s.end] for s in result.steps], ['Cancela la cita de Ana y Luis', 'consulta mañana'])
        self.assertEqual(calls, ['Cancela la cita de Ana y Luis', 'consulta mañana'])
        self.assertNotIn('confirmas', ' '.join(result.questions).lower())
        dependent = preview_text('Cancela la cita; luego consulta esa cita', MODEL, infer=infer)
        self.assertEqual(dependent.steps[1].status, 'clarification_required')
        self.assertEqual(preview_text('consulta A; consulta B; consulta C; consulta D; consulta E; consulta F', MODEL, infer=infer).status, 'split_required')
        for separator in ('; ', ' y ', ' luego ', ' después '):
            result = preview_text('consulta A' + separator + 'consulta B', MODEL, infer=infer)
            self.assertEqual(len(result.steps), 2)

    def test_voice_revision_requires_ratification_and_assessment(self):
        review = begin_transcript_review(SCOPE, 'Cancela la cita').review
        self.assertEqual(preview_ratified_transcript(review, SCOPE, 1, MODEL, ratified=False, infer=model('CANCEL_EVENT')).status, 'review_required')
        self.assertEqual(preview_ratified_transcript(review, SCOPE, 1, MODEL, ratified=True, infer=model('CANCEL_EVENT')).status, 'review_required')
        ready = record_uncertainty_assessment(review, SCOPE, 1, ()).review
        self.assertEqual(preview_ratified_transcript(ready, SCOPE, 1, MODEL, ratified=True, infer=model('CANCEL_EVENT')).status, 'missing_information')
        changed = edit_transcript(ready, SCOPE, 1, 'Cancela otra cita').review
        self.assertEqual(preview_ratified_transcript(changed, SCOPE, 1, MODEL, ratified=True, infer=model('CANCEL_EVENT')).status, 'review_required')


if __name__ == '__main__':
    unittest.main()
