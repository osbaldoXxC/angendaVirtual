from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase

from agenda_nlu.integral_turn import ROOT, interpret, predictors
from agenda_nlu.text_turn import _interpret


TEXT = "Revisa si estoy libre mañana"
FIXTURE = Path("fixture")


def prediction(text, day):
    start = text.index(day)
    return {
        "status": "experimental_candidate",
        "intent": "CHECK_AVAILABILITY",
        "entity_source": "crf",
        "entities": [{"label": "DATE", "start": start, "end": start + len(day), "text": day}],
    }


def clarify(*_):
    return SimpleNamespace(status="clarification_required", questions=[])


class OwnAvailabilityTest(TestCase):
    def test_preserves_literal_day_and_offsets(self):
        for text, day in ((TEXT, "mañana"),
                          ("  ¿Revisa si estoy libre el 29 de febrero de 2028?  ", "29 de febrero de 2028")):
            with self.subTest(text=text):
                result = _interpret(text, FIXTURE, lambda *_: prediction(text, day), clarify)
                self.assertEqual(result, {
                    "status": "candidate", "candidate": {"intent": "CHECK_AVAILABILITY", "dateText": day},
                })

    def test_rejects_false_intent_date_origin_offsets_and_duplicates(self):
        valid = prediction(TEXT, "mañana")
        entity = valid["entities"][0]
        for fake in (
            dict(valid, intent="QUERY_EVENTS"),
            dict(valid, entity_source="literal"),
            dict(valid, entities=[]),
            dict(valid, entities=[dict(entity, label="TIME")]),
            dict(valid, entities=[dict(entity, text="hoy")]),
            dict(valid, entities=[dict(entity, start=entity["start"] - 1)]),
            dict(valid, entities=[dict(entity, end=float(entity["end"]))]),
            dict(valid, entities=[entity, entity]),
        ):
            with self.subTest(fake=fake):
                result = _interpret(TEXT, FIXTURE, lambda *_: fake, clarify)
                self.assertEqual(result["status"], "clarification_required")
                self.assertNotIn("candidate", result)

    def test_keeps_ambiguous_negated_cross_owner_and_invalid_dates_out(self):
        for text, day in (
            ("Revisa si estoy libre mañana o pasado mañana", "mañana"),
            ("Revisa si estoy libre mañana a las diez", "mañana"),
            ("Revisa si no estoy libre mañana", "mañana"),
            ("No revises si estoy libre mañana", "mañana"),
            ("Revisa si Ana está libre mañana", "mañana"),
            ("Revisa si estoy libre mañana en la agenda de Ana", "mañana"),
            ("Revisa si estoy libre el 29 de febrero de 2029", "29 de febrero de 2029"),
        ):
            with self.subTest(text=text):
                result = _interpret(text, FIXTURE, lambda *_: prediction(text, day), clarify)
                self.assertEqual(result["status"], "clarification_required")
                self.assertNotIn("candidate", result)

    def test_delegated_grammar_keeps_its_existing_prediction_contract(self):
        result = _interpret("Consulta la disponibilidad para mañana", FIXTURE,
                            lambda *_: {"status": "experimental_candidate", "intent": "CHECK_AVAILABILITY"})
        self.assertEqual(result, {
            "status": "candidate", "candidate": {"intent": "CHECK_AVAILABILITY", "dateText": "mañana"},
        })

    def test_real_model_recognizes_own_availability_in_batch(self):
        try:
            models = predictors(ROOT / "ml/artifacts")
        except (FileNotFoundError, ImportError) as exc:
            self.skipTest(f"Local INT8 fixture not provisioned: {exc}")

        text = "Consulta mis citas hoy; revisa si estoy libre mañana"
        actual = interpret(text, models)
        self.assertEqual(actual["status"], "multiple")
        self.assertEqual(
            [(text[step["start"]:step["end"]], step["result"]["candidate"]) for step in actual["steps"]],
            [("Consulta mis citas hoy", {"intent": "QUERY_EVENTS", "dateText": "hoy"}),
             ("revisa si estoy libre mañana", {"intent": "CHECK_AVAILABILITY", "dateText": "mañana"})],
        )
