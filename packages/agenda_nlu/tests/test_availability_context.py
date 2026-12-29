from unittest import TestCase

from agenda_nlu.integral_turn import ROOT, interpret, predictors


class AvailabilityContextTest(TestCase):
    def test_real_service_asks_for_day_to_show_own_appointments(self):
        try:
            models = predictors(ROOT / "ml/artifacts")
        except (FileNotFoundError, ImportError) as exc:
            self.skipTest(f"Local INT8 fixture not provisioned: {exc}")
        self.assertEqual(interpret("¿Estoy libre?", models), {
            "status": "clarification_required",
            "questions": ["¿De qué día quieres ver tus citas para revisar tu disponibilidad?"],
        })
        self.assertEqual(interpret("Consulta mis citas mañana", models), {
            "status": "candidate", "candidate": {"intent": "QUERY_EVENTS", "dateText": "mañana"},
        })
