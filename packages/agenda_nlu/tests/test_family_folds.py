from collections import Counter
from dataclasses import replace
import unittest

from agenda_nlu.family_folds import family_folds
from agenda_nlu.weak_training import Record


def row(id, group, intent, text=None):
    return Record(id, text or ('frase '+id), 'train', group, intent, (), 'synthetic')


class FamilyFoldsTest(unittest.TestCase):
    def test_deterministic_isolation_coverage_and_copies(self):
        rows = [row('a1','a','A','Cita ÁRBOL'),row('a2','a2','A','  cita árbol  '.strip()),
                row('b','b','A'), row('c','c','B'), row('d','d','B'), row('e','e','A')]
        folds = family_folds(rows)
        self.assertEqual(folds, family_folds(list(reversed(rows))))
        seen = Counter()
        for train, validation in folds:
            self.assertTrue(train and validation)
            self.assertEqual({r.intent for r in train}, {'A','B'})
            self.assertFalse({r.group for r in train} & {r.group for r in validation})
            self.assertFalse({r.text.casefold().strip() for r in train} & {r.text.casefold().strip() for r in validation})
            self.assertTrue(all(r.split == 'train' for r in train))
            self.assertTrue(all(r.split == 'validation' for r in validation))
            self.assertTrue(all(v is not next(r for r in rows if r.id == v.id) for v in validation))
            seen.update(r.id for r in validation)
        self.assertEqual(seen, Counter({r.id:1 for r in rows}))
        self.assertTrue(all(r.split == 'train' for r in rows))
        self.assertTrue(any({'a1','a2'} <= {r.id for r in validation} for _,validation in folds))

    def test_rejects_invalid_and_infeasible_inputs(self):
        data=[row('a','a','A'),row('b','b','A'),row('c','c','A')]
        for invalid in ([], data+[data[0]], [replace(data[0],split='validation')]+data[1:],
                        [data[0],row('b','b','B'),data[2]]):
            with self.assertRaises(ValueError): family_folds(invalid)
        with self.assertRaises(ValueError): family_folds(data,1)
        with self.assertRaises(ValueError): family_folds(data,True)
        with self.assertRaises(ValueError): family_folds(data,4)

    def test_unsatisfiable_shared_intents(self):
        # Four groups pairwise linked by unique intents require four distinct folds.
        records=[]
        for i in range(4):
            for j in range(i+1,4):
                for g in (i,j): records.append(row(f'{i}{j}-{g}',str(g),f'{i}{j}'))
        with self.assertRaises(ValueError): family_folds(records,3)

    def test_pooled_macro_f1_and_two_directions_of_refusal(self):
        from agenda_nlu.family_experiment import summarize
        pairs = [('A','A'),('A','OUT_OF_SCOPE'),('OUT_OF_SCOPE','A')]
        result = summarize(pairs)
        self.assertAlmostEqual(result['macro_f1'], .25)
        self.assertEqual(result['missed_refusals'], 1)
        self.assertEqual(result['false_refusals'], 1)
        with self.assertRaises(ValueError):
            summarize([('A','B')])



    def test_collection_uses_only_the_winning_variant(self):
        from agenda_nlu.family_experiment import compare
        from unittest.mock import patch
        data = [row(str(i),str(i),name) for i,name in enumerate(["A","A","B","B"])]
        def score(folds, config):
            wins = config["profile"] == "prefix" and not config["balance"]
            pairs = [(r.intent, r.intent if wins else "A") for _, valid in folds for r in valid]
            return {r.id: wins for _, valid in folds for r in valid}, pairs
        scores = {}
        with patch("agenda_nlu.family_experiment.fold_predictions", side_effect=score):
            selection = compare(data, collect=scores)
        self.assertEqual(scores, {r.id: True for r in data})
        self.assertEqual(selection["selected"]["profile"], "prefix")
        self.assertFalse(selection["selected"]["balance"])


if __name__ == '__main__': unittest.main()
