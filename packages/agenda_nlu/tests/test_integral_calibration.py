import unittest
from unittest.mock import patch

import torch

from agenda_nlu import integral_calibration
from agenda_nlu.integral_calibration import evaluate_model


class Model:
    names = ("CREATE_EVENT", "OUT_OF_SCOPE")
    temperature = 0.5

    def logits(self, texts):
        return torch.tensor([[2.0, 0.0], [0.0, 2.0]])[:len(texts)] / self.temperature


class CalibrationTests(unittest.TestCase):
    def test_recovers_raw_and_compares_historical_temperature(self):
        rows = [{"split": "validation", "intent": "CREATE_EVENT", "text": "uno"},
                {"split": "validation", "intent": "OUT_OF_SCOPE", "text": "dos"}]
        result = evaluate_model(Model(), rows)
        expected = -torch.log_softmax(torch.tensor([2.0, 0.0], dtype=torch.double), 0)[0]
        self.assertAlmostEqual(result["raw"]["nll"], expected.item())
        self.assertLess(result["historical"]["nll"], result["raw"]["nll"])
        self.assertEqual(result["segments_historical"]["intent"]["CREATE_EVENT"]["rows"], 1)
        self.assertEqual(result["segments_historical"]["risk_proxy"]["mutation_or_approval"]["rows"], 1)

    def test_refuses_non_validation(self):
        with self.assertRaisesRegex(ValueError, "validation"):
            evaluate_model(Model(), [{"split": "test", "intent": "CREATE_EVENT", "text": "uno"}])

    def test_rankings_are_diagnostic_and_do_not_fit_an_ood_threshold(self):
        rows = [{"split": "validation", "intent": "CREATE_EVENT", "text": "uno"}]
        with patch.object(integral_calibration, "OOD", ("dos",)):
            result = integral_calibration.compare_unknowns(Model(), rows)
        self.assertIsNone(result["threshold"])
        self.assertEqual(result["rankings"]["unknown_probability"]["auroc"], 1.)
        self.assertEqual(result["rankings"]["entropy"]["auroc"], .5)
        with patch.object(integral_calibration, "OOD", ("uno",)), self.assertRaises(ValueError):
            integral_calibration.compare_unknowns(Model(), rows)

    def test_ood_keeps_model_prediction_guarded_frame_and_interpreter_distinct(self):
        blocked = "Compra una pizza para cenar"
        agenda_query = "¿Qué tengo hoy?"

        def predict(_directory, text):
            intent = "QUERY_EVENTS" if text == blocked else "OUT_OF_SCOPE"
            return {"status": "experimental_candidate", "intent": intent, "entities": []}

        models = {name: (name, predict) for name in ("primary", "creation", "secondary")}
        with (
            patch.object(integral_calibration, "OOD", (blocked, agenda_query)),
            patch.object(integral_calibration, "development", return_value=([], [])),
            patch.object(integral_calibration, "components", return_value={}),
            patch.object(integral_calibration, "predictors", return_value=models),
        ):
            report = integral_calibration.run()["ood"]

        rejected, clarified = report["cases"]
        self.assertEqual(rejected["combined_models"]["intent"], "QUERY_EVENTS")
        self.assertEqual(rejected["guarded_hybrid"]["intent"], "OUT_OF_SCOPE")
        self.assertEqual(rejected["guarded_hybrid"]["provenance"], "scope")
        self.assertTrue(rejected["explicit_rule_rejection"])
        self.assertEqual(rejected["interpreter_status"], "unsupported")
        self.assertTrue(rejected["interpreter_rejected"])

        self.assertFalse(clarified["explicit_rule_rejection"])
        self.assertEqual(clarified["guarded_hybrid"]["intent"], "OUT_OF_SCOPE")
        self.assertEqual(clarified["interpreter_status"], "clarification_required")
        self.assertFalse(clarified["interpreter_rejected"])
        self.assertEqual(report["combined_models_intents"], {"QUERY_EVENTS": 1, "OUT_OF_SCOPE": 1})
        self.assertEqual(report["guarded_hybrid_intents"], {"OUT_OF_SCOPE": 2})
        self.assertEqual(report["interpreter_rejections"], 1)
