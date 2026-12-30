from dataclasses import replace
import unittest
from unittest.mock import patch

from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.context_entities import extract, features, tokens_of
from agenda_nlu.context_training import train
from agenda_nlu.weak_training import Record


TEXT = 'Agenda «taller de brújulas» mañana.'
TITLE = 'taller de brújulas'
START = TEXT.index(TITLE)
TAGS = {'O': 0, 'B-EVENT_TITLE': 1, 'I-EVENT_TITLE': 2}


def record(identifier='a'):
    return Record(identifier, TEXT, 'train', 'grupo-' + identifier, 'CREATE_EVENT',
                  (EntitySpan(START, START + len(TITLE), 'EVENT_TITLE'),), 'synthetic-test')


class Tagger:
    def __init__(self, labels):
        self.labels = labels
        self.seen = None

    def tag(self, features_arg):
        self.seen = features_arg
        return self.labels


class ContextEntitiesTest(unittest.TestCase):
    def test_rejects_validation_unknown_labels_and_incomplete_oof(self):
        row = record()
        invalid = [
            [replace(row, split='validation')],
            [replace(row, intent='INVALID_INTENT')],
            [replace(row, spans=(EntitySpan(START, START + len(TITLE), 'UNKNOWN'),))],
        ]
        for rows in invalid:
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                train(rows)
        for predictions in ({}, {'a': 'INVALID_INTENT'}, {'a': 'CREATE_EVENT', 'extra': 'QUERY_EVENTS'}):
            with self.subTest(predictions=predictions), self.assertRaises(ValueError):
                train([row], predictions=predictions)
        rejected = replace(record('b'), intent='OUT_OF_SCOPE', spans=())
        with self.assertRaises(ValueError):
            train([row, rejected], predictions={'a': 'CREATE_EVENT'})

    def test_out_of_scope_never_calls_entity_tagger(self):
        tagger = Tagger([])
        self.assertEqual(extract(tagger, TEXT, 'OUT_OF_SCOPE', TAGS), ())
        self.assertIsNone(tagger.seen)

    def test_invalid_bio_or_incomplete_predictions_are_rejected(self):
        count = len(tokens_of(TEXT))
        for labels in (['I-EVENT_TITLE'] + ['O'] * (count - 1), ['O'] * (count - 1),
                       ['B-UNKNOWN'] + ['O'] * (count - 1)):
            with self.subTest(labels=labels), self.assertRaises(ValueError):
                extract(Tagger(labels), TEXT, 'CREATE_EVENT', TAGS)

    def test_unicode_quotes_preserve_offsets(self):
        tokens = tokens_of(TEXT)
        labels = []
        for token in tokens:
            if token.start == START:
                labels.append('B-EVENT_TITLE')
            elif START < token.start < START + len(TITLE):
                labels.append('I-EVENT_TITLE')
            else:
                labels.append('O')
        tagger = Tagger(labels)
        result = extract(tagger, TEXT, 'CREATE_EVENT', TAGS)
        self.assertEqual(result, (EntitySpan(START, START + len(TITLE), 'EVENT_TITLE'),))
        self.assertEqual(TEXT[result[0].start:result[0].end], TITLE)
        self.assertTrue(all(tagger.seen[i]['quoted'] for i, token in enumerate(tokens)
                            if START <= token.start < START + len(TITLE)))
        self.assertFalse(tagger.seen[0]['quoted'])

    def test_training_and_inference_share_features_with_oof_intent(self):
        row = record()
        captured = []

        def capture(text, tokens, intent):
            result = features(text, tokens, intent)
            captured.append(result)
            return result

        with patch('agenda_nlu.context_entities.features', side_effect=capture):
            raw, tags = train([row], predictions={'a': 'QUERY_EVENTS'})
        self.assertIsInstance(raw, bytes)
        self.assertTrue(raw)
        tagger = Tagger(['O'] * len(tokens_of(TEXT)))
        self.assertEqual(extract(tagger, TEXT, 'QUERY_EVENTS', tags), ())
        self.assertEqual(captured, [tagger.seen])
        self.assertTrue(all(item['intent'] == 'QUERY_EVENTS' for item in tagger.seen))


if __name__ == '__main__':
    unittest.main()
