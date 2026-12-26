"""Local STT subprocess: WAV stdin to unratified transcript JSON stdout.

The trusted host controls admission, validates the model provenance, enforces an
interruptible deadline and authenticates its actual scope. This adapter never
stores audio, logs speech or treats transcription as an approved instruction.
"""
import json
import os
import sys
from pathlib import Path
from uuid import uuid4

from .temporal_dialogue import TemporalScope
from .voice_stream import CHUNK_LIMIT, MAX_SAMPLES, _HEADER, transcribe_pcm_wav, vosk_factory

_MAX_BYTES = _HEADER.size + MAX_SAMPLES * 2


def _chunks(stream):
    """Bound consumption, including one extra byte to detect an oversized WAV."""
    remaining = _MAX_BYTES + 1
    while remaining:
        data = stream.read(min(CHUNK_LIMIT, remaining))
        if not data:
            return
        if not isinstance(data, bytes):
            raise TypeError('Binary stream required')
        remaining -= len(data)
        yield data


def _factory(path):
    from vosk import Model, SetLogLevel
    SetLogLevel(-1)
    return vosk_factory(Model(str(path)))


def transcribe(stream, model_path, *, factory=_factory):
    """Produce review-only text; scope here is ephemeral, never authorization."""
    if not isinstance(model_path, (str, Path)) or not str(model_path):
        return {'status':'unavailable'}
    path = Path(model_path)
    if not path.is_absolute() or not path.is_dir() or not callable(factory):
        return {'status':'unavailable'}
    try:
        def create():
            return factory(path)()
        scope = TemporalScope(*(str(uuid4()) for _ in range(4)))
        result = transcribe_pcm_wav(scope, _chunks(stream), create=create, active=lambda: True)
        if result.status == 'review_required' and result.review is not None:
            text = result.review.text
            if len(text) > 512 or '\r' in text or '\n' in text:
                return {'status':'invalid'}
            response = {'status':'review_required','text':text}
            confidence = getattr(result, 'confidence', None)
            if confidence is not None:
                response['confidence'] = confidence
            return response
        return {'status':result.status if result.status in ('invalid','unavailable') else 'unavailable'}
    except Exception:
        return {'status':'unavailable'}


def main():
    try:
        result = transcribe(sys.stdin.buffer, os.environ.get('AGENDA_STT_MODEL', ''))
    except Exception:
        result = {'status':'unavailable'}
    sys.stdout.buffer.write((json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n').encode('utf-8'))
    sys.stdout.buffer.flush()


if __name__ == '__main__':
    main()
