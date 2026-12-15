from datetime import date, datetime, timedelta, timezone
from unittest import TestCase

from agenda_nlu.spanish_temporal import resolve_mentions


class SpanishTemporalTests(TestCase):
    def request(self, day="mañana", zone="America/Guatemala", kind="TIMED", **fields):
        return resolve_mentions(kind, day=day, zone=zone,
                                reference=datetime(2026, 12, 13, 1, tzinfo=timezone.utc), **fields)

    def test_local_date_and_elapsed_duration(self):
        result = self.request(start="a las cuatro de la tarde", duration="una hora").result
        self.assertEqual(result.starts_at_utc, datetime(2026, 12, 13, 22, tzinfo=timezone.utc))
        self.assertEqual(result.ends_at_utc - result.starts_at_utc, timedelta(hours=1))
        self.assertIsNone(self.request(start="16:00").result.ends_at_utc)
        self.assertIsNone(self.request(start="16:00", end="17:30", duration="una hora").result)
        self.assertIn("04:00 o 16:00", self.request(start="a las cuatro").question)

    def test_calendar_date_interval(self):
        result = self.request(day="de hoy a mañana", kind="ALL_DAY").result
        self.assertEqual(result.civil_start, date(2026, 12, 12))
        self.assertEqual(result.civil_end, date(2026, 12, 14))
        self.assertIsNone(self.request(kind="ALL_DAY", end_day="pasado mañana").result)
        self.assertIsNone(self.request(kind="DATE_ONLY", start="14:00").result)

    def test_clock_changes_require_explicit_choice(self):
        gap = self.request("8 de marzo de 2026", "America/New_York", start="02:30")
        self.assertEqual(gap.result.reason, "nonexistent")
        fold = self.request("1 de noviembre de 2026", "America/New_York", start="01:30")
        self.assertEqual(len(fold.result.candidates), 2)
        choice = fold.result.candidates[1]
        confirmed = self.request("1 de noviembre de 2026", "America/New_York",
                                 start="01:30", start_offset=choice.utc_offset)
        self.assertEqual(confirmed.result.starts_at_utc, choice.instant_utc)
