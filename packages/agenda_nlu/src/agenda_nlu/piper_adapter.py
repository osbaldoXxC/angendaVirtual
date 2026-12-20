"""Isolated Piper synthesis candidate with pinned local voice files."""

from dataclasses import dataclass
from hashlib import file_digest
from io import BytesIO
from pathlib import Path
import re
import wave

from .local_speech import RATES


# Laboratory budget for one preview, including the WAV header.
MAX_PREVIEW_WAV_BYTES = 2 * 1024 * 1024


class _PreviewBuffer(BytesIO):
    def write(self, data) -> int:
        if self.tell() + memoryview(data).nbytes > MAX_PREVIEW_WAV_BYTES:
            raise ValueError("Piper preview exceeds the WAV buffer budget")
        return super().write(data)


@dataclass(frozen=True)
class PiperVoiceFiles:
    model: Path
    model_sha256: str
    config_sha256: str

    @property
    def config(self) -> Path:
        return self.model.with_suffix(".onnx.json")


def _matches(path: Path, digest: str) -> bool:
    if not path.is_absolute() or not re.fullmatch(r"[a-f0-9]{64}", digest):
        return False
    try:
        if not path.is_file():
            return False
        with path.open("rb") as content:
            return file_digest(content, "sha256").hexdigest() == digest
    except OSError:
        return False


class PiperSynthesisCandidate:
    """Produce a short-lived WAV buffer for already authorized text.

    The caller owns privacy classification, playback, cancellation and scope
    validation. This evaluation never downloads files or enqueues playback.
    """

    def __init__(self, files: PiperVoiceFiles):
        if (
            files.model.suffix != ".onnx"
            or not _matches(files.model, files.model_sha256)
            or not _matches(files.config, files.config_sha256)
        ):
            raise ValueError("Unverified Piper voice files")

        from piper_tts import PiperVoice, SynthesisConfig

        self._voice = PiperVoice.load(
            files.model, config_path=files.config, use_cuda=False
        )
        self._synthesis_config = SynthesisConfig

    def synthesize(self, text: str, rate: float = 1.0) -> bytes | None:
        if (
            not isinstance(text, str)
            or not text.strip()
            or type(rate) not in (int, float)
            or rate not in RATES
        ):
            return None

        with _PreviewBuffer() as audio:
            try:
                with wave.open(audio, "wb") as output:
                    self._voice.synthesize_wav(
                        text, output, syn_config=self._synthesis_config(length_scale=1 / rate)
                    )
                audio.seek(0)
                with wave.open(audio, "rb") as output:
                    if output.getnframes() == 0:
                        return None
                return audio.getvalue()
            except (ValueError, OSError, wave.Error, EOFError, RuntimeError):
                return None
