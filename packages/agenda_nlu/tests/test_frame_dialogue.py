import json
import unittest
from pathlib import Path

from agenda_nlu.frame_dialogue import diagnostic_texts, evaluate


class FrameDialogueTest(unittest.TestCase):
    def test_reserved_texts_are_stable_and_include_batch_parts(self):
        texts = diagnostic_texts()
        self.assertEqual(texts, diagnostic_texts())
        self.assertEqual(len(texts), len(set(texts)))
        self.assertIn("Consulta mis citas hoy; consulta mis citas mañana", texts)
        self.assertIn("consulta mis citas mañana", texts)
        self.assertIn("El lugar es biblioteca", texts)

    def test_supplied_predictor_and_safe_rejection(self):
        calls = []
        def predictor(directory, text):
            calls.append((directory, text))
            return {"status": "experimental_candidate", "intent": "QUERY_EVENTS", "entities": []}
        result = evaluate(Path("fixture"), predictor)
        json.dumps(result)
        self.assertFalse(result["activated"])
        self.assertEqual(result["groups"]["external"]["passed"], 2)
        self.assertTrue(all(text not in ("Compra boletos", "Consulta mis citas hoy; compra boletos")
                            for _, text in calls))
        self.assertTrue(all(text in diagnostic_texts() for _, text in calls))
        self.assertEqual(result["groups"]["batch"]["passed"], 6)

    def test_confirmation_without_context_never_becomes_a_candidate(self):
        from agenda_nlu.text_turn import _interpret
        for text in ("Sí, confirmo", "Acepto la propuesta", "confirmo"):
            result = _interpret(text, Path("fixture"), lambda *_: self.fail("unexpected inference"))
            self.assertEqual(result["status"], "clarification_required")
            self.assertNotIn("candidate", result)

    def test_temporal_context_checks_scope_revision_expiry_and_explicit_reply(self):
        from agenda_nlu.frame_dialogue import _context_case, _CONTEXT_FIRST, _CONTEXT_REPLY
        def predictor(_, text):
            if text == _CONTEXT_FIRST:
                return {"status": "experimental_candidate", "intent": "CREATE_EVENT"}
            if text != _CONTEXT_REPLY:
                return {"status": "experimental_candidate", "intent": "QUERY_EVENTS", "entities": []}
            return {"status": "experimental_candidate", "intent": "PROVIDE_INFORMATION",
                    "entity_source": "crf", "entities": [{"label": "TIME", "text": "03:30",
                                                           "start": 11, "end": 16}]}
        report = evaluate(Path("fixture"), predictor)
        self.assertEqual(report["groups"]["temporal_context"], {"cases": 5, "passed": 5})
        self.assertEqual(_context_case(Path("fixture"), predictor, reply="La hora es 3"),
                         "clarification_required")
        self.assertEqual(_context_case(Path("fixture"), lambda *_: {}), "model_mismatch")

    def test_prediction_mismatch_is_counted(self):
        result = evaluate(Path("fixture"), lambda *_: {"status": "experimental_candidate", "intent": "CREATE_EVENT"})
        self.assertLess(result["groups"]["batch"]["passed"], result["groups"]["batch"]["cases"])


if __name__ == "__main__":
    unittest.main()
