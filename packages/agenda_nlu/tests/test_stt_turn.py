import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from agenda_nlu.stt_turn import transcribe
from agenda_nlu.voice_stream import RATE


def wav(pcm):
    return struct.pack('<4sI4s4sIHHIIHH4sI',b'RIFF',len(pcm)+36,b'WAVE',b'fmt ',16,1,1,RATE,RATE*2,2,16,b'data',len(pcm))+pcm


class SttTurnTest(unittest.TestCase):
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
