"""Serve partials and one final result from a single authorized PCM stream."""
import json
import os
from pathlib import Path
import sys

from .stt_turn import _factory
from .voice_stream import MAX_SAMPLES, _read_text


def recognize(stream, create, emit):
    recognizer = create()
    segments = []
    scores = []
    total = 0
    tail = b""
    last = ""

    def commit(raw):
        text, confidence = _read_text(raw)
        if text:
            segments.append(text)
            scores.append(confidence)

    def transcript(current=""):
        text = " ".join([*segments, current]).strip()
        if len(text) > 512 or "\n" in text or "\r" in text:
            raise ValueError("Invalid transcript")
        return text

    try:
        while chunk := stream.read1(8192):
            total += len(chunk)
            if total > MAX_SAMPLES * 2:
                return {"status": "invalid"}
            chunk = tail + chunk
            tail = chunk[-1:] if len(chunk) % 2 else b""
            pcm = chunk[:-1] if tail else chunk
            if not pcm:
                continue
            if recognizer.AcceptWaveform(pcm):
                commit(recognizer.Result())
                current = ""
            else:
                current = json.loads(recognizer.PartialResult()).get("partial", "")
                if not isinstance(current, str):
                    raise ValueError("Invalid partial")
            text = transcript(current.strip())
            if text != last:
                emit({"status": "partial", "text": text})
                last = text
        if not total or tail:
            return {"status": "invalid"}
        commit(recognizer.FinalResult())
        text = transcript()
        if not text:
            return {"status": "invalid"}
        result = {"status": "review_required", "text": text}
        if scores and all(score is not None for score in scores):
            result["confidence"] = min(scores)
        return result
    finally:
        recognizer.Reset()


def main():
    def emit(value):
        print(json.dumps(value, ensure_ascii=True, separators=(",", ":")), flush=True)

    try:
        model = Path(os.environ["AGENDA_STT_MODEL"])
        if not model.is_absolute() or not model.is_dir():
            raise ValueError("Invalid model")
        result = recognize(sys.stdin.buffer, _factory(model), emit)
    except Exception:
        result = {"status": "unavailable"}
    emit(result)


if __name__ == "__main__":
    main()
