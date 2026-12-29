from datetime import time
from unittest import TestCase

from agenda_nlu.clock_turn import ROOT, candidate_models, refined
from agenda_nlu.dictated_creation import DICTATED, literal_clock
from agenda_nlu.integral_turn import interpret_with
from agenda_nlu.spanish_times import normalize_time


def dictated(mention, day="mañana"):
    return f"Agenda taller de acuarela {day} a las {mention} para pintar en estudio modalidad virtual"


class ClockOnTheHourTest(TestCase):
    def test_resolves_only_explicit_periods_with_existing_twelve_rules(self):
        for mention, expected in (
            ("una en punto de la mañana", time(1)),
            ("siete en punto de la mañana", time(7)),
            ("11 en punto de la mañana", time(11)),
            ("cuatro en punto de la tarde", time(16)),
            ("12 en punto de la tarde", time(12)),
            ("doce en punto de la noche", time(0)),
        ):
            with self.subTest(mention=mention):
                self.assertEqual(literal_clock(mention), expected)
                self.assertEqual(normalize_time(mention).value, expected)

        for mention, candidates in (
            ("doce en punto de la mañana", (time(0), time(12))),
            ("11 en punto de la noche", (time(11), time(23))),
        ):
            with self.subTest(mention=mention):
                actual = normalize_time(mention)
                self.assertEqual(actual.status, "ambiguous")
                self.assertEqual(actual.candidates, candidates)
                self.assertIsNone(literal_clock(mention))

    def test_rejects_mixed_minutes_periods_or_missing_period(self):
        for mention in (
            "siete en punto", "siete en punto am", "siete en punto por la mañana",
            "siete en punto de la mañana pm", "siete y media en punto de la mañana",
            "siete en punto y cuarto de la mañana", "07:00 en punto de la mañana",
            "13 en punto de la tarde", "0 en punto de la noche",
        ):
            with self.subTest(mention=mention):
                self.assertEqual(normalize_time(mention).status, "invalid")
                self.assertIsNone(literal_clock(mention))

    def test_ordinary_location_starting_with_punto_is_preserved(self):
        text = dictated("siete en punto de la mañana").replace("en estudio", "en punto de encuentro")
        self.assertIsNotNone(DICTATED.fullmatch(text))

    def test_real_int8_turn_preserves_fields_and_keeps_unsafe_inputs_in_clarification(self):
        try:
            models = candidate_models(ROOT / "ml/artifacts")
        except (FileNotFoundError, ImportError) as exc:
            self.skipTest(f"Local INT8 fixture not provisioned: {exc}")
        predictor = refined(models)

        for mention in ("siete en punto de la mañana", "7 en punto de la mañana",
                        "cuatro en punto de la tarde", "12 en punto de la noche"):
            with self.subTest(mention=mention):
                text = dictated(mention)
                actual = interpret_with(text, models, predictor)
                self.assertEqual(actual["status"], "candidate")
                candidate = actual["candidate"]
                self.assertEqual(candidate["intent"], "CREATE_EVENT")
                self.assertEqual([(e["label"], e["value"]) for e in candidate["entities"]], [
                    ("EVENT_TITLE", "taller de acuarela"), ("DATE", "mañana"), ("TIME", mention),
                    ("REASON", "pintar"), ("LOCATION", "estudio"), ("MODALITY", "virtual"),
                ])
                for entity in candidate["entities"]:
                    self.assertEqual(text[entity["start"]:entity["end"]], entity["value"])
                self.assertEqual(candidate["entities"][2]["start"], text.index(mention))

        clear = dictated("siete en punto de la mañana")
        for text in (
            dictated("doce en punto de la mañana"), dictated("11 en punto de la noche"),
            dictated("siete en punto de la mañana", "el 2028-02-30"),
            dictated("siete en punto de la mañana o a las ocho de la mañana"),
            dictated("siete en punto de la mañana hasta las seis en punto de la mañana"),
            clear.replace("estudio", "punto de la noche"),
            clear.replace("para pintar en estudio", "en punto de la tarde para pintar"),
            clear.replace("siete en punto de la mañana para pintar en estudio", "07:00 en punto pm para pintar"),
            "No agendes" + clear[len("Agenda"):],
        ):
            with self.subTest(text=text):
                actual = interpret_with(text, models, predictor)
                self.assertEqual(actual["status"], "clarification_required")
                self.assertNotIn("candidate", actual)
