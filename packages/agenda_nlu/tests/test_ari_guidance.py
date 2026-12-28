import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from agenda_nlu.ari_guidance import guidance, predict
from agenda_nlu.text_turn import _interpret


class AriGuidanceTest(unittest.TestCase):
    def test_generic_only(self):
        def preview(*args):
            return SimpleNamespace(status="clarification_required", questions=[])
        for text, marker in [
            ("Oye Ari, chécame mi agenda porfa", "día"),
            ("No la borres", "descartar"),
            ("No la borres, solo cancélala.", "cancelar sin eliminarla"),
            ("No la canceles, mejor elimínala", "impacto"),
            ("Quita eso", "cita"),
            ("Quise decir martes", "corregir"),
            ("Tengo consulta mañana tempranito", "hora"),
            ("Revisa mi cita y luego cancela el taller", "primero"),
        ]:
            with self.subTest(text=text):
                self.assertIn(marker, guidance(text))
        result = _interpret("Quita eso", Path("."), None, previewer=preview)
        self.assertEqual(result["status"], "clarification_required")
        self.assertNotIn("candidate", result)

    def test_do_not_replace_specific_question_or_interpret_quoted_title(self):
        def preview(*args):
            return SimpleNamespace(status="clarification_required", questions=["¿Cuál es el lugar?"])
        with patch("agenda_nlu.ari_guidance.predict", side_effect=AssertionError):
            result = _interpret("Quita eso", Path("."), None, previewer=preview)
            self.assertEqual(result["questions"], ["¿Cuál es el lugar?"])
            self.assertIsNone(guidance("no quiero nada"))

    def test_optional_weights_cannot_grant_actions(self):
        with TemporaryDirectory() as tmp:
            bad = Path(tmp) / "ari-20000.npz"
            bad.write_bytes(b"invalid")
            self.assertIsNone(predict(bad, "hola"))
        for label in ("solicitud.aprobar", "cita.eliminar", "voz.sin_permiso"):
            with patch("agenda_nlu.ari_guidance.predict", return_value=label):
                self.assertIsNone(guidance("hola"))
        with patch("agenda_nlu.ari_guidance.predict", return_value="cita.sin_fecha"):
            self.assertIn("fecha", guidance("apuntame una junta"))
