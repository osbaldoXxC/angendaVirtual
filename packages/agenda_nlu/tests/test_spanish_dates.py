import unittest
from datetime import date, datetime, timezone
from agenda_nlu.spanish_dates import normalize_spanish_date


class SpanishDatesTest(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2027, 1, 1, 2, tzinfo=timezone.utc)

    def resolve(self, text):
        return normalize_spanish_date(text, self.now, 'America/Guatemala')

    def test_relative_uses_local_day(self):
        self.assertEqual(self.resolve('mañana').start, date(2027, 1, 1))
        self.assertEqual(self.resolve('pasado mañana').start, date(2027, 1, 2))
        self.assertEqual(self.resolve('hace 2 semanas').start, date(2026, 12, 17))

    def test_absolute_and_missing_year(self):
        self.assertEqual(self.resolve('el 29 de febrero de 2028').start, date(2028, 2, 29))
        self.assertEqual(self.resolve('29 de febrero de 2027').status, 'clarification_required')
        self.assertEqual(self.resolve('18 de enero').status, 'clarification_required')
        self.assertEqual(self.resolve('el próximo lunes').status, 'clarification_required')

    def test_ranges_and_zone(self):
        result = self.resolve('de 1 de enero de 2027 a 3 de enero de 2027')
        self.assertEqual((result.start, result.end), (date(2027, 1, 1), date(2027, 1, 3)))
        self.assertEqual(self.resolve('de mañana a ayer').status, 'clarification_required')
        self.assertEqual(normalize_spanish_date('hoy', self.now, 'No/Such_Zone').status, 'unavailable')
        self.assertEqual(normalize_spanish_date('hoy', datetime(2027, 1, 1), 'UTC').status, 'invalid')


if __name__ == '__main__':
    unittest.main()
