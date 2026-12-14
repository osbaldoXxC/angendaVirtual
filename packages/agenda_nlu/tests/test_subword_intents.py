import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import torch

from agenda_nlu.intent_probe import probes, PROBES
from agenda_nlu.subword_intents import features, fit, SubwordIntentModel
from agenda_nlu.subword_turn import load_predictor, interpret_subwords
from agenda_nlu.owner_approval import local_directory
from agenda_nlu.weak_training import Record


class SubwordTests(unittest.TestCase):
    def test_refusals_never_teach_slots_or_an_operation(self):
        from dataclasses import replace
        from agenda_nlu.bio_alignment import EntitySpan
        from agenda_nlu.scope_policy import require_training_scope
        from agenda_nlu.weak_training import prepare
        rejection=Record("external","¿Me envías un correo personal?","train","family","OUT_OF_SCOPE",(),"test")
        require_training_scope([rejection])
        invalid=(replace(rejection,spans=(EntitySpan(1,3,"LOCATION"),)),replace(rejection,intent="CREATE_EVENT"))
        for row in invalid:
            with self.assertRaisesRegex(ValueError,"Rejections|Rebuild curation"):
                prepare([row])
            with self.assertRaisesRegex(ValueError,"Rejections|Rebuild curation"):
                fit([row],[Record("held","día","validation","another","QUERY_EVENTS",(),"test")])
        with self.assertRaises(ValueError):
            require_training_scope([replace(rejection,split="test")])

    def test_probes_exclude_collisions_and_cover_each_intent(self):
        selected = probes([])
        self.assertEqual(len(selected), 56)
        self.assertEqual(len({intent for intent, _ in selected}), 28)
        with self.assertRaises(ValueError):
            probes([{"text": selected[0][1].upper() + "!"}])

    def test_only_train_fits_vocabulary_and_roundtrip_preserves_scores(self):
        train = [Record(str(i), "ejemplo de cita " + intent, "train", str(i), intent, (), "test")
                 for i, intent in enumerate(PROBES)]
        valid = [Record("eval", "palabraexclusiva", "validation", "eval", "QUERY_EVENTS", (), "test")]
        with self.assertRaises(ValueError):
            features(train + valid)
        prior = torch.get_num_threads()
        try:
            torch.set_num_threads(1)
            model, _ = fit(train, valid, epochs=1)
            self.assertNotIn("palabraexclusiva", model.vectorizers[1].vocabulary_)
            with TemporaryDirectory() as folder:
                model.save(folder)
                restored = SubwordIntentModel.load(folder)
                texts = ["consulta las citas del martes", "cita con Ángela"]
                torch.testing.assert_close(model.logits(texts), restored.logits(texts))
        finally:
            torch.set_num_threads(prior)


    def test_prefix_model_normalization_and_balanced_roundtrip(self):
        from agenda_nlu.subword_intents import command_prefix
        self.assertEqual(command_prefix("Por favor, ¿podrías añadir la cita de mañana?"), "añadir la cita")
        self.assertEqual(command_prefix("No borres mi cita"), "no borres mi")
        train = [Record(str(i), "Crea cita " + name, "train", str(i), name, (), "test")
                 for i, name in enumerate(PROBES)]
        valid = [Record("eval", "palabraexclusiva", "validation", "eval", "QUERY_EVENTS", (), "test")]
        prior = torch.get_num_threads()
        try:
            torch.set_num_threads(1)
            model, settings = fit(train, valid, epochs=2, profile="prefix", balance=True, fixed=True)
            self.assertEqual(settings["selected_epoch"], 2)
            # Fold probabilities must not depend on the reserved labels, even via temperature.
            from dataclasses import replace
            unseen = [replace(valid[0], intent="label_unavailable")]
            fold, info = fit(train, unseen, epochs=2, profile="prefix", balance=True,
                             fixed=True, out_of_fold=True)
            self.assertEqual(info["temperature"], 1.)
            torch.testing.assert_close(fold.weight, model.weight)
            with self.assertRaises(ValueError):
                fit(train, valid, out_of_fold=True)
            self.assertEqual(len(model.vectorizers), 3)
            with TemporaryDirectory() as folder:
                model.save(folder)
                restored = SubwordIntentModel.load(folder)
                texts = ["Por favor, consulta mis citas", "No borres mi cita"]
                torch.testing.assert_close(model.logits(texts), restored.logits(texts))
                path = Path(folder) / "subwords.json"
                metadata = json.loads(path.read_text(encoding="utf8"))
                metadata["profile"] = "unknown"
                path.write_text(json.dumps(metadata), encoding="utf8")
                with self.assertRaises(ValueError):
                    SubwordIntentModel.load(folder)
        finally:
            torch.set_num_threads(prior)

    @unittest.skipUnless(os.getenv("AGENDA_SYNTHETIC_TEXT_MODEL") == "1", "local model disabled")
    def test_int8_requires_verified_graph_and_can_handle_multiple_steps(self):
        root = local_directory() / "weak"
        path = Path(__file__).resolve().parents[3] / "docs/ml/EVIDENCIA-VALIDACION-FAMILIAS.json"
        evidence = json.loads(path.read_text(encoding="utf8"))["development"]
        altered = dict(evidence, artifacts={**evidence["artifacts"], "intent.int8.onnx": "f"*64})
        with self.assertRaises(ValueError):
            load_predictor(root, altered, int8=True)
        phrase = "Consulta mis citas de mañana"
        result = interpret_subwords("; ".join([phrase]*5), root, int8=True)
        self.assertEqual(result["status"], "multiple")
        self.assertEqual([s["result"]["candidate"]["dateText"] for s in result["steps"]], ["mañana"]*5)
        self.assertEqual(interpret_subwords(phrase+"; hazme una compra", root, int8=True)["status"],
                         "unsupported")

    @unittest.skipUnless(os.getenv("AGENDA_SYNTHETIC_TEXT_MODEL") == "1", "local model disabled")
    def test_verified_inference_respects_scope_and_isolates_steps(self):
        root = local_directory() / "weak"
        path = Path(__file__).resolve().parents[3] / "docs/ml/EVIDENCIA-SUBPALABRAS.json"
        evidence = json.loads(path.read_text(encoding="utf8"))
        changed = dict(evidence, crf_sha256="0"*64)
        with self.assertRaises(ValueError):
            load_predictor(root, changed)
        refused = interpret_subwords("Envía un correo personal", root)
        self.assertEqual(refused["status"], "unsupported")
        phrase = "Cancela la cita «Consulta ficticia»"
        result = interpret_subwords(phrase + "; " + phrase, root)
        self.assertEqual(result["status"], "multiple")
        for step in result["steps"]:
            self.assertEqual(step["result"]["candidate"],
                             {"intent": "CANCEL_EVENT", "title": "Consulta ficticia"})
        self.assertEqual(interpret_subwords("Agenda una cita", root)["status"], "clarification_required")
