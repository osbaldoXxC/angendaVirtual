from unittest import TestCase
from unittest.mock import patch

from agenda_nlu import integral_evaluation as evaluation


class IntegralPanelsTest(TestCase):
    def test_civil_panels_score_as_creation_frames(self):
        with (
            patch.object(evaluation, "development", return_value=([], [])),
            patch.object(evaluation, "probes", return_value=[]),
            patch.object(evaluation.colloquial, "probes", return_value=[]),
        ):
            panels = evaluation.panels()

        for name in ("civil_short", "civil_quoted"):
            with self.subTest(panel=name):
                rows = panels[name]
                predictions = {
                    row["text"]: {
                        "intent": "CREATE_EVENT",
                        "entity_source": "crf",
                        "entities": [dict(span, text=span["value"]) for span in row["entities"]],
                    }
                    for row in rows
                }
                _, scores = evaluation.evaluate(
                    rows, predictions.__getitem__, sources=evaluation.SOURCES
                )
                details = evaluation.details(
                    rows, list(predictions.values()), sources=evaluation.SOURCES
                )

                self.assertEqual(len(rows), 24)
                self.assertEqual(scores["metrics"]["exact_frames"], 24)
                self.assertEqual(details["by_intent"]["CREATE_EVENT"]["exact_frames"], 24)
