"""Server-side candidate STT adapter. No storage, uploads, auto-acceptance or NLU actions."""
from collections.abc import Callable, Iterable
from contextlib import ExitStack
import json
from math import isfinite
from struct import Struct
from time import monotonic
from typing import Protocol

from .temporal_dialogue import TemporalScope, _valid_scope
from .transcription_review import ReviewOutcome, begin_transcript_review

_HEADER = Struct("<4sI4s4sIHHIIHH4sI")
RATE = 16000
CHUNK_LIMIT = 65_536
MAX_SAMPLES = RATE * 60


class Recognizer(Protocol):
    def AcceptWaveform(self, data: bytes) -> bool: ...
    def Result(self) -> str: ...
    def FinalResult(self) -> str: ...
    def Reset(self) -> None: ...


def vosk_factory(spanish_stt_model):
    """Use an independently provisioned, verified Spanish acoustic model only for STT."""
    def create():
        from vosk import KaldiRecognizer
        return KaldiRecognizer(spanish_stt_model, RATE)
    return create


def _read_text(value):
    data = json.loads(value)
    if not isinstance(data, dict) or not isinstance(data.get("text"), str):
        raise ValueError("Invalid recognition result")
    return data["text"].strip()


def transcribe_pcm_wav(scope: TemporalScope, chunks: Iterable[bytes], *,
                       create: Callable[[], Recognizer], active: Callable[[], bool],
                       clock: Callable[[], float] = monotonic) -> ReviewOutcome:
    """Consume canonical RIFF PCM16 mono 16 kHz WAV after a coordinator grants a slot.

    The transport enforces an interruptible deadline, read limits and authentication.
    Reject unsupported chunks and any mismatch between real byte count and header.
    The stricter WAV duration limit bounds the complete stream below 10 MB.
    """
    try:
        with ExitStack() as cleanup:
            closer = getattr(chunks, "close", None)
            if callable(closer):
                cleanup.callback(closer)
            return _consume(scope, chunks, create, active, clock, cleanup)
    except (ValueError, TypeError, RuntimeError, OSError, ImportError, StopIteration, OverflowError):
        return ReviewOutcome("unavailable")


def _consume(scope, chunks, create, active, clock, cleanup: ExitStack) -> ReviewOutcome:
    header, tail, pieces = bytearray(), b"", []
    recognizer = None
    declared = None
    actual = 0

    try:
        if not _valid_scope(scope):
            return ReviewOutcome("invalid")
        start = previous = clock()

        def allowed():
            nonlocal previous
            now = clock()
            if not isfinite(now) or not previous <= now or not now - start < 60:
                return False
            previous = now
            return active() is True

        source = iter(chunks)
        # An iterable can own an independent generator holding the last frame.
        if source is not chunks:
            closer = getattr(source, "close", None)
            if callable(closer):
                cleanup.callback(closer)
        while True:
            if not allowed():
                return ReviewOutcome("unavailable")
            try:
                data = next(source)
            except StopIteration:
                break
            if not allowed():
                return ReviewOutcome("unavailable")
            if not isinstance(data, bytes) or not 0 < len(data) <= CHUNK_LIMIT:
                return ReviewOutcome("invalid")
            if declared is None:
                take = min(len(data), _HEADER.size - len(header))
                header.extend(data[:take])
                data = data[take:]
                if len(header) != _HEADER.size:
                    continue
                fields = _HEADER.unpack(header)
                declared = fields[-1]
                if (not 0 < declared <= MAX_SAMPLES * 2 or declared % 2 or fields !=
                        (b"RIFF", declared + 36, b"WAVE", b"fmt ", 16, 1, 1, RATE, RATE * 2, 2, 16, b"data", declared)):
                    return ReviewOutcome("invalid")
                if len(data) > declared:
                    return ReviewOutcome("invalid")
                recognizer = create()
                cleanup.callback(recognizer.Reset)
                if not allowed():
                    return ReviewOutcome("unavailable")
            actual += len(data)
            if actual > declared:
                return ReviewOutcome("invalid")
            data = tail + data
            tail = data[-1:] if len(data) % 2 else b""
            if tail:
                data = data[:-1]
            if data and recognizer.AcceptWaveform(data):
                if not allowed():
                    return ReviewOutcome("unavailable")
                pieces.append(_read_text(recognizer.Result()))
        if actual != declared or tail or not recognizer:
            return ReviewOutcome("invalid")
        if not allowed():
            return ReviewOutcome("unavailable")
        pieces.append(_read_text(recognizer.FinalResult()))
        if not allowed():
            return ReviewOutcome("unavailable")
        return begin_transcript_review(scope, " ".join(p for p in pieces if p))
    finally:
        pieces.clear()
        header.clear()
        tail = data = b""
