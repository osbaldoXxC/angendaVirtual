import unittest
from agenda_nlu.literal_bio import literal_entities
from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.request_refinement import refine_request


def frame(text, intent, spans=()):
    return dict(status='experimental_candidate', intent=intent, entity_source='crf',
                entities=literal_entities(text, [EntitySpan(text.index(value), text.index(value)+len(value), label)
                                                  for label, value in spans]))


class RequestTests(unittest.TestCase):
    def test_title_requires_both_models_and_preserves_existing_slots(self):
        text = 'Agenda visita al planetario mañana a las 7.'
        base = frame(text, 'CREATE_EVENT', [('DATE', 'mañana'), ('TIME', '7')])
        result = refine_request(text, base, base, base)
        self.assertEqual([e['text'] for e in result['entities']], ['visita al planetario', 'mañana', '7'])
        self.assertEqual(base['entities'][0]['label'], 'DATE')
        self.assertIs(refine_request(text, base, frame(text, 'CREATE_EVENT'), base), base)

    def test_query_requires_exact_specialist_reference(self):
        text = 'Quiero ver el evento revisión dental.'
        base = frame(text, 'QUERY_EVENTS')
        expert = frame(text, 'QUERY_EVENTS', [('EVENT_REFERENCE', 'revisión dental')])
        self.assertEqual(refine_request(text, base, base, expert)['entities'], expert['entities'])
        self.assertIs(refine_request(text, base, base, base), base)
        wrong = dict(expert, intent='CREATE_EVENT')
        self.assertIs(refine_request(text, base, base, wrong), base)

    def test_ambiguous_or_untrusted_input_is_unchanged(self):
        for text in ('Agenda visita y comida mañana a las 7.', 'No agenda visita mañana.',
                     'Agenda «visita» mañana.'):
            base = frame(text, 'CREATE_EVENT')
            self.assertIs(refine_request(text, base, base, base), base)
        text = 'Quiero ver el evento revisión dental.'
        base = frame(text, 'QUERY_EVENTS')
        invalid = dict(base, status='unavailable')
        self.assertIs(refine_request(text, base, base, invalid), base)


if __name__ == '__main__':
    unittest.main()
