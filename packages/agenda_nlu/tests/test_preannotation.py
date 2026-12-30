import unittest
from agenda_nlu.preannotation import suggest
from agenda_nlu.semantic_catalog import load_catalog


class PreannotationTest(unittest.TestCase):
    def test_unicode_and_unreviewed_offsets(self):
        text = 'Agenda mañana a las 9:30 en la oficina.'
        result = suggest(text)
        self.assertEqual(result['intents'], ['CREATE_EVENT'])
        self.assertIn('incomplete', result['flags'])
        self.assertEqual([e['label'] for e in result['entities']], ['DATE', 'TIME'])
        for entity in result['entities']:
            self.assertEqual(text[entity['start']:entity['end']], entity['value'])
            self.assertEqual(entity['action'], 0)

    def test_uncertainty_negation_and_excess(self):
        self.assertIn('negative', suggest('No canceles la cita')['flags'])
        self.assertEqual(suggest('algo incomprensible')['intents'], [])
        result = suggest('Haz seis cosas: crea A, crea B, consulta C, crea D, crea E y crea F')
        self.assertEqual(result['status'], 'split_required')
        self.assertEqual(result['intents'], [])
        self.assertEqual(result['entities'], [])
        self.assertNotIn('negative', suggest('Agenda mañana sin hora')['flags'])
        linked = suggest('Cancela mañana y crea pasado mañana')
        self.assertEqual([e['action'] for e in linked['entities']], [0, 1])
        result = suggest('Cancela mañana y crea otra cita')
        self.assertEqual(result['intents'], ['CANCEL_EVENT', 'CREATE_EVENT'])
        self.assertEqual(result['entities'][0]['action'], 0)

    def test_catalog_membership(self):
        catalog = load_catalog()
        for text in ('Aprueba la solicitud SOL-SINT-123', 'Agéndame una cita virtual el 18 de enero de 2027',
                     'Recuérdame 15 minutos antes', '¿Estoy libre mañana?'):
            result = suggest(text)
            self.assertTrue(set(result['intents']) <= set(catalog['intents']))
            self.assertTrue(all(item['label'] in catalog['entities'] for item in result['entities']))


if __name__ == '__main__':
    unittest.main()
