import unittest
from copy import deepcopy
from agenda_nlu.training_clock_revision import revise, validate_bio


def fixture():
    text = 'Agenda revisión a las 10 en punto de la mañana en el aula.'
    time = 'a las 10'
    place = 'el aula'
    return dict(id='fixture', group='g', split='train', intent='CREATE_EVENT', text=text,
                source='curated-es-v2/agreement', reviewed_by_human=False,
                entities=[dict(label='TIME', start=text.index(time), end=text.index(time)+len(time), value=time),
                          dict(label='LOCATION', start=text.index(place), end=text.index(place)+len(place), value=place)])


class TrainingClockRevisionTests(unittest.TestCase):
    def test_extension_and_reproducibility(self):
        item = fixture()
        original = deepcopy(item)
        result, changes = revise([item], set())
        self.assertEqual(item, original)
        self.assertEqual(result, revise([item], set())[0])
        self.assertEqual(len(changes), 1)
        self.assertEqual(result[0]['entities'][0]['value'], 'a las 10 en punto de la mañana')
        self.assertEqual(result[0]['entities'][0]['start'], item['entities'][0]['start'])
        self.assertEqual(result[0]['entities'][1], item['entities'][1])
        self.assertFalse(result[0]['clock_revision']['reviewed_by_human'])
        validate_bio(result[0])
        self.assertEqual(revise(result, set())[1], [])

    def test_exclusions(self):
        for field, value in [('split', 'validation'), ('intent', 'UPDATE_EVENT'),
                             ('source', 'other'), ('reviewed_by_human', True)]:
            item = fixture(); item[field] = value
            self.assertEqual(revise([item], set()), ([item], []))

    def test_overlap_and_partition_guard(self):
        item = fixture()
        with self.assertRaises(ValueError):
            revise([item], {'g'})
        text = item['text']; start = text.index('mañana')
        item['entities'].append(dict(label='DATE', start=start, end=start+6, value='mañana'))
        with self.assertRaises(ValueError):
            revise([item], set())

    def test_other_expression_untouched(self):
        item = fixture()
        item['text'] = item['text'].replace('en punto', 'y media')
        self.assertEqual(revise([item], set())[1], [])
