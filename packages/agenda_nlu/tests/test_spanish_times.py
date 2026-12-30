import unittest
from datetime import time, timedelta
from agenda_nlu.spanish_times import normalize_duration, normalize_reminder_offset, normalize_time


class SpanishTimesTest(unittest.TestCase):
    def test_explicit_times(self):
        for text, expected in (("14:35", time(14, 35)), ("09:05", time(9, 5)),
                               ("las tres y media de la tarde", time(15, 30)),
                               ("doce a. m.", time(0)), ("12 pm", time(12)),
                               ("mediodía", time(12)), ("medianoche", time(0)),
                               ("las doce de la noche", time(0))):
            with self.subTest(text=text):
                self.assertEqual(normalize_time(text).value, expected)
        self.assertEqual(normalize_time("9", clock_format="24h").value, time(9))

    def test_ambiguity_is_preserved(self):
        for text in ("las tres", "tres de la noche"):
            with self.subTest(text=text):
                result = normalize_time(text)
                self.assertEqual(result.status, "ambiguous")
                self.assertEqual(result.candidates, (time(3), time(15)))
                self.assertIsNone(result.value)
        self.assertEqual(normalize_time("doce de la mañana").status, "ambiguous")

    def test_invalid_times_are_not_repaired(self):
        for text in ("24:00", "13 pm", "9:60", "mañana", "3 pm de la tarde"):
            with self.subTest(text=text):
                self.assertEqual(normalize_time(text).status, "invalid")

    def test_duration_and_offset_limits(self):
        for text, minutes in (("un minuto", 1), ("una hora y media", 90),
                              ("dos horas y treinta minutos", 150), ("un cuarto de hora", 15),
                              ("365 días", 365 * 1440)):
            with self.subTest(text=text):
                self.assertEqual(normalize_duration(text).value, timedelta(minutes=minutes))
                self.assertEqual(normalize_reminder_offset(text).value, timedelta(minutes=minutes))
        for text in ("0 minutos", "366 días", "365 días y 1 minuto", "-1 minuto", "1 mes"):
            with self.subTest(text=text):
                self.assertEqual(normalize_reminder_offset(text).status, "invalid")
