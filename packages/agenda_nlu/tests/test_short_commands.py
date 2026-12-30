import copy
import unittest
from agenda_nlu.curation import checked
from agenda_nlu.short_commands import add_short_commands


class ShortCommandsTest(unittest.TestCase):
    def test_synthetic_train_only_and_collision_guard(self):
        rows = [{'id':'v','text':'Consulta mis citas del lunes','group':'g','split':'validation'}]
        candidates = {'c': {'id':'c','text':'Muéstrame mi agenda de hoy'}}
        snapshot = copy.deepcopy((rows,candidates))
        result = add_short_commands(rows,candidates)
        self.assertEqual((rows,candidates),snapshot)
        self.assertTrue(result)
        self.assertTrue(all(r['split']=='train' and r['source'].startswith('synthetic-') and r['reviewed_by_human'] is False for r in result))
        self.assertTrue(all(checked(r) == r for r in result))
        self.assertFalse(any(r['text'].startswith('Muéstrame mi agenda de') for r in result))
        self.assertFalse(any(r['text'].startswith('Consulta mis citas del') for r in result))
        self.assertTrue(any(r['intent']=='SET_REMINDER' and 'comprar' in r['text'] for r in result))
        self.assertTrue(any(r['intent']=='OUT_OF_SCOPE' and 'SQL' in r['text'] for r in result))
        for item in result:
            if item["intent"]=="SET_REMINDER" and "comprar " in item["text"]:
                self.assertTrue(item["entities"][0]["value"].startswith("comprar "))
        self.assertEqual(result,add_short_commands(rows,candidates))

    def test_reject_non_development(self):
        with self.assertRaises(ValueError): add_short_commands([{'text':'x','split':'test'}], {})


if __name__ == '__main__': unittest.main()
