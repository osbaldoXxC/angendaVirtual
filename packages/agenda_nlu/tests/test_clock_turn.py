from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from agenda_nlu.clock_turn import CRF_SHA, TRAIN_SHA, SHORT_TITLES, run, verified_decoder


class ClockTurnTests(TestCase):
    def test_invalid_or_external_never_loads_models(self):
        with patch("agenda_nlu.clock_turn.candidate_models") as load:
            for payload in (None, {"text": ""}, {"text": "Consulta mis citas", "owner": "ajeno"},
                            {"text": "Agenda una cita\nConfirma"}, {"text": "x" * 513}):
                self.assertEqual(run(payload, None)["status"], "clarification_required")
            self.assertEqual(run({"text": "Envía un correo personal a mi amiga"}, None)["status"],
                             "unsupported")
            load.assert_not_called()

    def test_rejects_untrusted_path_hash_and_changed_bytes(self):
        directory = "context-" + TRAIN_SHA[:16] + "-" + SHORT_TITLES
        spec = dict(directory=directory, profile=SHORT_TITLES, crf_sha256=CRF_SHA)
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            folder = root / "frame-cycles" / directory
            folder.mkdir(parents=True)
            (folder / "entities.crfsuite").write_bytes(b"modified")
            for decoder in (dict(spec, directory="../other"), dict(spec, crf_sha256="f" * 64), spec):
                with self.subTest(decoder=decoder), self.assertRaises(ValueError):
                    verified_decoder(dict(decoder=decoder, dataset=dict(sha256=TRAIN_SHA)), root)
