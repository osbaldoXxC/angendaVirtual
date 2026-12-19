import hashlib
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import wave

from agenda_nlu.piper_adapter import PiperSynthesisCandidate, PiperVoiceFiles


class PiperCandidateTests(unittest.TestCase):
    def test_requires_both_local_hashes_before_loading_the_optional_engine(self):
        with TemporaryDirectory() as root:
            files = self.write_fixture(Path(root))
            files.config.write_text("unexpected", encoding="utf-8")
            with patch.dict("sys.modules", {"piper_tts": None}):
                with self.assertRaisesRegex(ValueError, "Unverified Piper voice files"):
                    PiperSynthesisCandidate(files)

    def test_synthesizes_an_ephemeral_wav_at_an_allowed_rate(self):
        with TemporaryDirectory() as root:
            files = self.write_fixture(Path(root))
            requests = []

            def synthesize_wav(text, output, *, syn_config):
                requests.append((text, syn_config.length_scale))
                output.setnchannels(1)
                output.setsampwidth(2)
                output.setframerate(22050)
                output.writeframes(b"\x00\x02" * 20)

            def load(model, *, config_path, use_cuda):
                self.assertEqual(model, files.model)
                self.assertEqual(config_path, files.config)
                self.assertFalse(use_cuda)
                return SimpleNamespace(synthesize_wav=synthesize_wav)

            module = SimpleNamespace(
                PiperVoice=SimpleNamespace(load=load),
                SynthesisConfig=lambda **kwargs: SimpleNamespace(**kwargs),
            )
            with patch.dict("sys.modules", {"piper_tts": module}):
                candidate = PiperSynthesisCandidate(files)
                self.assertIsNone(candidate.synthesize(" ", 1.0))
                self.assertIsNone(candidate.synthesize("Cita ficticia", 3.0))
                data = candidate.synthesize("Cita ficticia", 0.5)

            self.assertEqual(requests, [("Cita ficticia", 2.0)])
            self.assertIsInstance(data, bytes)
            with wave.open(BytesIO(data), "rb") as output:
                self.assertEqual(output.getframerate(), 22050)
                self.assertEqual(output.getnframes(), 20)
            self.assertEqual(sorted(path.name for path in Path(root).iterdir()),
                             ["voice.onnx", "voice.onnx.json"])

    @staticmethod
    def write_fixture(path):
        model = path / "voice.onnx"
        config = model.with_suffix(".onnx.json")
        model.write_bytes(b"synthetic model fixture")
        config.write_bytes(b"{}")
        def digest(content):
            return hashlib.sha256(content).hexdigest()
        return PiperVoiceFiles(model, digest(model.read_bytes()), digest(config.read_bytes()))
