from dataclasses import replace
import unittest
from unittest.mock import patch

from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.refined_crf import train_crf
from agenda_nlu.tokenizers import TokenSpan
from agenda_nlu.validation_hybrid import _entity_training
from agenda_nlu.weak_training import Record


def record(identifier, text, intent, spans=(), split='train'):
    return Record(identifier, text, split, 'grupo-' + identifier, intent, spans, 'synthetic-test')


class CrfRejectionTests(unittest.TestCase):
    def setUp(self):
        self.creation = record('c', 'Agenda mapa', 'CREATE_EVENT', (EntitySpan(7, 11, 'EVENT_TITLE'),))
        self.refusal = record('r', 'Compra pan', 'OUT_OF_SCOPE')

    def test_refined_fit_excludes_refusals_but_validates_all_records(self):
        with patch('agenda_nlu.refined_crf.BioCrfBaseline') as baseline:
            baseline.return_value.native_bytes.return_value = b'modelo'
            self.assertEqual(train_crf([self.refusal, self.creation]), b'modelo')
            examples = baseline.return_value.fit_train.call_args.args[0]
            self.assertEqual([example.text for example in examples], ['Agenda mapa'])
            self.assertEqual(examples[0].labels, ('O', 'B-EVENT_TITLE'))
            with self.assertRaises(ValueError):
                train_crf([self.refusal, self.refusal])
            with self.assertRaises(ValueError):
                train_crf([replace(self.refusal, spans=(EntitySpan(0, 6, 'EVENT_TITLE'),))])

    def test_refined_rejects_refusal_only_before_fitting(self):
        with patch('agenda_nlu.refined_crf.BioCrfBaseline') as baseline:
            with self.assertRaises(ValueError):
                train_crf([self.refusal])
            baseline.assert_not_called()

    def test_validation_fit_filters_train_refusals_without_mutating_records(self):
        tokens = (TokenSpan('Agenda', 0, 6, 1), TokenSpan('mapa', 7, 11, 1))
        refused_tokens = (TokenSpan('Compra', 0, 6, 1), TokenSpan('pan', 7, 10, 1))
        validation = replace(self.creation, id='v', split='validation')
        records = [(self.refusal, refused_tokens, (), (), (0, 0)),
                   (self.creation, tokens, (), (), (0, 1)),
                   (validation, tokens, (), (), (0, 1))]
        original = list(records)
        examples = _entity_training(records, {0: 'O', 1: 'B-EVENT_TITLE'})
        self.assertEqual(records, original)
        self.assertEqual([example.text for example in examples], ['Agenda mapa'])
        self.assertEqual(examples[0].labels, ('O', 'B-EVENT_TITLE'))
        with self.assertRaises(ValueError):
            _entity_training([records[0], records[2]], {0: 'O', 1: 'B-EVENT_TITLE'})


if __name__ == '__main__':
    unittest.main()
