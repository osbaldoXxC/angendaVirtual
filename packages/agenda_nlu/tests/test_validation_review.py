import unittest
from agenda_nlu.validation_review import inspect


def row(intent, text, spans=()):
    entities = []
    for label, value in spans:
        start = text.index(value)
        entities.append(dict(label=label, start=start, end=start + len(value), value=value))
    return dict(id='fixture', split='validation', intent=intent, text=text, entities=entities)


class ValidationReviewTests(unittest.TestCase):
    def test_missing_title_and_reference(self):
        item = row('UPDATE_EVENT', 'Cambia el título de la charla del 5 de mayo de 2029 a «nuevo nombre».', [('DATE', '5 de mayo de 2029')])
        self.assertEqual([(s['kind'], s['issue']) for s in inspect(item)], [('reference', 'omission'), ('title', 'omission')])

    def test_reference_subspan_and_no_title_choice(self):
        item = row('UPDATE_EVENT', 'Modifica el título de la charla del 5 de mayo a «nuevo nombre».', [('EVENT_REFERENCE', 'charla'), ('CHANGE', 'nuevo nombre')])
        self.assertEqual([(s['kind'], s['issue']) for s in inspect(item)], [('reference', 'subspan')])
        item['entities'][-1]['label'] = 'EVENT_TITLE'
        self.assertEqual(len(inspect(item)), 1)

    def test_time_subspan_and_complete_on_both_intents(self):
        text = 'Revisa para mañana a las 9 y 45 de la mañana.'
        for intent in ('CHECK_AVAILABILITY', 'CREATE_EVENT'):
            self.assertEqual(inspect(row(intent, text, [('TIME', 'a las 9')]))[0]['issue'], 'subspan')
            self.assertEqual(inspect(row(intent, text, [('TIME', 'a las 9 y 45 de la mañana')])), [])
        self.assertEqual(inspect(row('CREATE_EVENT', 'Agenda a las 8 en punto de la tarde.'))[0]['issue'], 'omission')

    def test_rejects_other_splits(self):
        item = row('UPDATE_EVENT', 'x')
        item['split'] = 'train'
        with self.assertRaises(ValueError):
            inspect(item)
