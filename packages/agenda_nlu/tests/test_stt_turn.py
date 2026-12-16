import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from agenda_nlu.stt_turn import transcribe
from agenda_nlu.temporal_dialogue import TemporalScope
from agenda_nlu.voice_stream import CHUNK_LIMIT, MAX_SAMPLES, RATE, transcribe_pcm_wav


def wav(pcm):
    return struct.pack('<4sI4s4sIHHIIHH4sI',b'RIFF',len(pcm)+36,b'WAVE',b'fmt ',16,1,1,RATE,RATE*2,2,16,b'data',len(pcm))+pcm


class SttTurnTest(unittest.TestCase):
    scope = TemporalScope(*("00000000-0000-0000-0000-000000000001",) * 4)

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
