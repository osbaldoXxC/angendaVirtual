import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
import io
from unittest.mock import patch
from types import SimpleNamespace
from datetime import datetime, timezone
from pathlib import Path
from agenda_nlu.stt_turn import transcribe
from agenda_nlu.temporal_dialogue import TemporalScope
from agenda_nlu.transcription_review import (
    edit_transcript,
    prepare_reviewed_instructions,
    record_uncertainty_assessment,
)
from agenda_nlu.voice_stream import CHUNK_LIMIT, MAX_SAMPLES, RATE, transcribe_pcm_wav, vosk_factory


def wav(pcm):
    return struct.pack('<4sI4s4sIHHIIHH4sI',b'RIFF',len(pcm)+36,b'WAVE',b'fmt ',16,1,1,RATE,RATE*2,2,16,b'data',len(pcm))+pcm


class SttTurnTest(unittest.TestCase):
    scope = TemporalScope(*("00000000-0000-0000-0000-000000000001",) * 4)

    def test_vosk_word_confidence_is_enabled(self):
        calls = []
        recognizer = SimpleNamespace(SetWords=lambda enabled: calls.append(enabled))
        with patch.dict(sys.modules, {'vosk': SimpleNamespace(
                KaldiRecognizer=lambda model, rate: recognizer)}):
            self.assertIs(vosk_factory(object())(), recognizer)
        self.assertEqual(calls, [True])

    def test_confidence_is_lowest_aligned_word_across_segments(self):
        class Recognizer:
            def AcceptWaveform(self, data): return True
            def Result(self):
                return json.dumps({'text': 'cita mañana', 'result': [
                    {'word': 'cita', 'conf': .94}, {'word': 'mañana', 'conf': .32}]})
            def FinalResult(self):
                return json.dumps({'text': 'temprano', 'result': [
                    {'word': 'temprano', 'conf': .8}]})
            def Reset(self): pass

        with tempfile.TemporaryDirectory() as path:
            result = transcribe(io.BytesIO(wav(bytes(2))), path,
                                factory=lambda _: Recognizer)
        self.assertEqual(result, {'status': 'review_required',
                                  'text': 'cita mañana temprano', 'confidence': .32})

    def test_missing_invalid_or_unaligned_scores_do_not_claim_confidence(self):
        for words in (None, [{'word': 'cita', 'conf': float('nan')}],
                      [{'word': 'otra', 'conf': .9}],
                      [{'word': 'cita', 'conf': 1.1}],
                      [{'word': 'cita', 'conf': True}]):
            with self.subTest(words=words):
                class Recognizer:
                    def AcceptWaveform(self, data): return False
                    def FinalResult(self): return json.dumps({'text': 'cita', 'result': words})
                    def Reset(self): pass
                with tempfile.TemporaryDirectory() as path:
                    result = transcribe(io.BytesIO(wav(bytes(2))), path,
                                        factory=lambda _: Recognizer)
                self.assertEqual(result, {'status': 'review_required', 'text': 'cita'})

    def test_missing_score_in_one_segment_invalidates_all_confidence(self):
        class Recognizer:
            def AcceptWaveform(self, data): return True
            def Result(self):
                return json.dumps({'text': 'cita', 'result': [{'word': 'cita', 'conf': .9}]})
            def FinalResult(self): return json.dumps({'text': 'mañana'})
            def Reset(self): pass
        with tempfile.TemporaryDirectory() as path:
            result = transcribe(io.BytesIO(wav(bytes(2))), path, factory=lambda _: Recognizer)
        self.assertEqual(result, {'status': 'review_required', 'text': 'cita mañana'})

    def test_synthetic_audio_requires_uncertainty_review_before_preparation(self):
        events = []

        class Recognizer:
            def AcceptWaveform(self, data):
                return False

            def FinalResult(self):
                return json.dumps({"text": "cita mañana"})

            def Reset(self):
                events.append("reset")

        outcome = transcribe_pcm_wav(
            self.scope, [wav(bytes(2))], create=Recognizer,
            active=lambda: True, clock=lambda: 0,
        )
        self.assertEqual(outcome.status, "review_required")
        self.assertEqual(events, ["reset"])
        review = outcome.review
        self.assertIsNotNone(review)
        now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        prepare = lambda current, revision: prepare_reviewed_instructions(
            current, self.scope, revision, (), now, segmentation_unambiguous=True,
        )
        self.assertEqual(prepare(review, 1).status, "review_required")
        uncertain = record_uncertainty_assessment(
            review, self.scope, 1, ("fecha ambigua",),
        )
        self.assertEqual(uncertain.status, "review_required")
        self.assertEqual(prepare(uncertain.review, 1).status, "review_required")
        edited = edit_transcript(uncertain.review, self.scope, 1, "cita el lunes")
        self.assertEqual(edited.status, "review_required")
        self.assertEqual(prepare(edited.review, 2).status, "review_required")
        self.assertEqual(prepare(edited.review, 1).status, "stale")

    def test_silence_never_becomes_a_reviewable_instruction(self):
        events = []

        class Recognizer:
            def AcceptWaveform(self, data):
                return False

            def FinalResult(self):
                return json.dumps({"text": ""})

            def Reset(self):
                events.append("reset")

        outcome = transcribe_pcm_wav(
            self.scope, [wav(bytes(2))], create=Recognizer,
            active=lambda: True, clock=lambda: 0,
        )
        self.assertNotEqual(outcome.status, "review_required")
        self.assertIsNone(outcome.review)
        self.assertEqual(events, ["reset"])

    def test_cancellation_before_the_next_read_resets_and_closes(self):
        events = []

        class Recognizer:
            def AcceptWaveform(self, data):
                events.append("accepted")
                return False

            def Reset(self):
                events.append("reset")

        def chunks():
            try:
                yield wav(b"\0\0")
                self.fail("Cancellation must prevent another read")
            finally:
                events.append("closed")

        outcome = transcribe_pcm_wav(
            self.scope, chunks(), create=Recognizer,
            active=lambda: "accepted" not in events, clock=lambda: 0,
        )
        self.assertEqual(outcome.status, "unavailable")
        self.assertIsNone(outcome.review)
        self.assertEqual(events, ["accepted", "reset", "closed"])

    def test_cancellation_during_creation_or_decode_stops_before_the_next_call(self):
        for cancel_at in ("create", "decode"):
            with self.subTest(cancel_at=cancel_at):
                events = []

                class Recognizer:
                    def __init__(self):
                        events.append("create")

                    def AcceptWaveform(self, data):
                        events.append("decode")
                        return True

                    def Result(self):
                        raise AssertionError("Cancelled decoding must not collect text")

                    def Reset(self):
                        events.append("reset")

                class Stream:
                    def __iter__(self):
                        try:
                            yield wav(bytes(2))
                        finally:
                            events.append("iterator closed")

                    def close(self):
                        events.append("stream closed")

                stream = Stream()
                outcome = transcribe_pcm_wav(
                    self.scope, stream, create=Recognizer,
                    active=lambda: cancel_at not in events, clock=lambda: 0,
                )
                self.assertEqual(outcome.status, "unavailable")
                self.assertIsNone(outcome.review)
                expected = ["create"] if cancel_at == "create" else ["create", "decode"]
                self.assertEqual(events, expected + ["reset", "iterator closed", "stream closed"])

    def test_cleanup_failure_withholds_text_and_still_closes_input(self):
        events = []

        class Recognizer:
            def AcceptWaveform(self, data):
                return False

            def FinalResult(self):
                return json.dumps({"text": "cita ficticia"})

            def Reset(self):
                events.append("reset")
                raise RuntimeError("synthetic failure")

        class Stream:
            def __iter__(self):
                yield wav(bytes(2))

            def close(self):
                events.append("closed")

        outcome = transcribe_pcm_wav(
            self.scope, Stream(), create=Recognizer, active=lambda: True, clock=lambda: 0,
        )
        self.assertEqual(events, ["reset", "closed"])
        self.assertEqual(outcome.status, "unavailable")
        self.assertIsNone(outcome.review)

    def test_first_frame_larger_than_declared_never_starts_decoder(self):
        outcome = transcribe_pcm_wav(
            self.scope, [wav(bytes(2)) + bytes(2)], active=lambda: True,
            create=lambda: self.fail("Overrun reached decoder"), clock=lambda: 0,
        )
        self.assertEqual(outcome.status, "invalid")
        self.assertIsNone(outcome.review)

    def test_rejects_claimed_overlong_audio_and_oversize_chunks(self):
        header = bytearray(wav(b"\0\0")[:44])
        declared = (MAX_SAMPLES + 1) * 2
        struct.pack_into("<I", header, 4, declared + 36)
        struct.pack_into("<I", header, 40, declared)
        for chunk in (bytes(header), b"\0" * (CHUNK_LIMIT + 1)):
            result = transcribe_pcm_wav(
                self.scope, [chunk], create=lambda: self.fail("Invalid audio reached recognizer"),
                active=lambda: True, clock=lambda: 0,
            )
            self.assertEqual(result.status, "invalid")
            self.assertIsNone(result.review)

    def test_backwards_clock_fails_before_reading_audio(self):
        ticks = iter((10, 9))

        def chunks():
            self.fail("Untrusted clock must prevent reading")
            yield b""

        result = transcribe_pcm_wav(
            self.scope, chunks(), create=lambda: self.fail("Recognizer should not start"),
            active=lambda: True, clock=lambda: next(ticks),
        )
        self.assertEqual(result.status, "unavailable")
        self.assertIsNone(result.review)

    def test_pipe_contract_with_dummy_recognizer(self):
        code='''
import json
from unittest.mock import patch
from agenda_nlu import stt_turn
class Dummy:
 def AcceptWaveform(self,data): return False
 def FinalResult(self): return json.dumps({'text':'cita ficticia'})
 def Reset(self): pass
original=stt_turn.transcribe
def synthetic(stream, path):
    return original(stream, path, factory=lambda _: Dummy)
with patch.object(stt_turn, 'transcribe', synthetic):
    stt_turn.main()
'''
        with tempfile.TemporaryDirectory() as directory:
            env={**os.environ,'AGENDA_STT_MODEL':directory}
            result=subprocess.run([sys.executable,'-c',code],input=wav(b'\0\0'),capture_output=True,env=env,check=True)
            self.assertEqual(json.loads(result.stdout),{'status':'review_required','text':'cita ficticia'})
            self.assertEqual(result.stderr,b'')
            bad=subprocess.run([sys.executable,'-c',code],input=b'not a wave',capture_output=True,env=env,check=True)
            self.assertEqual(json.loads(bad.stdout),{'status':'invalid'})
            self.assertEqual(bad.stderr,b'')

    def test_missing_relative_model_and_no_audio_storage(self):
        import io
        self.assertEqual(transcribe(io.BytesIO(wav(b'\0\0')),'relative'),{'status':'unavailable'})
        self.assertEqual(transcribe(io.BytesIO(wav(b'\0\0')),''),{'status':'unavailable'})


if __name__=='__main__': unittest.main()
