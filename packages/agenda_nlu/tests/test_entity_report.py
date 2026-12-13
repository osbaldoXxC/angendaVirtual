from dataclasses import replace
from unittest import TestCase

from agenda_nlu.entity_report import EntityPrediction, EntitySpan, TokenSpan, evaluate_entities

LABELS = {"O": 0, "B-date": 1, "I-date": 2, "B-name": 3}
ROW = EntityPrediction("a", "validation", "próximo día", (EntitySpan(0, 11, "date"),),
                       (TokenSpan("próximo", 0, 7, 4), TokenSpan("día", 8, 11, 5)),
                       ("B-date", "I-date"), "create", "write", "high")


class EntityTests(TestCase):
    def test_exact_boundaries_and_type_per_example(self):
        partial = replace(ROW, example_id="b", predicted_bio=("B-date", "O"))
        wrong = replace(ROW, example_id="c", predicted_bio=("O", "B-name"))
        report = evaluate_entities([ROW, partial, wrong], LABELS)
        self.assertEqual(report.exact_sequences, 1)
        self.assertEqual(report.quality.overall.micro.f1, 1 / 3)
        self.assertEqual(report.quality.overall.by_entity["date"].precision, .5)
        self.assertEqual(report.quality.overall.by_entity["name"].f1, 0)

    def test_empty_entities_do_not_inflate_f1(self):
        empty = replace(ROW, expected=(), predicted_bio=("O", "O"))
        self.assertIsNone(evaluate_entities([empty], LABELS).quality.overall.micro.f1)

    def test_invalid_evidence(self):
        for rows in ([ROW, ROW], [replace(ROW, split="train")],
                     [ROW, replace(ROW, example_id="b", split="test")],
                     [replace(ROW, expected=ROW.expected * 2)],
                     [replace(ROW, predicted_bio=("I-date", "O"))]):
            with self.assertRaises(ValueError):
                evaluate_entities(rows, LABELS)
