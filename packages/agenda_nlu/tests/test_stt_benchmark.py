import json
import os
import subprocess
import sys
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from agenda_nlu.stt_benchmark import benchmark, metrics
from agenda_nlu.voice_stream import RATE


def wav(pcm):
    return struct.pack('<4sI4s4sIHHIIHH4sI',b'RIFF',len(pcm)+36,b'WAVE',b'fmt ',16,1,1,RATE,RATE*2,2,16,b'data',len(pcm))+pcm


class SttBenchmarkTest(unittest.TestCase):
    def test_metrics_do_not_expose_text(self):
        result=metrics('Cita con Ana mañana','cita con Ana hoy',['Ana','mañana'])
        self.assertEqual(result['wer'],.25)
        self.assertEqual((result['critical_total'],result['critical_preserved']), (2,1))
        self.assertNotIn('Ana',json.dumps(result))
        with self.assertRaises(ValueError): metrics('cita hoy','cita hoy',['ayer'])

    def test_binary_stdin_rejects_trailing_bytes_before_loading_model(self):
        with tempfile.TemporaryDirectory() as directory:
            command=[sys.executable, "-m", "agenda_nlu.stt_benchmark", "--model", directory,
                     "--reference", "cita ficticia"]
            result=subprocess.run(command, input=wav(b"\x1a\x00"*RATE)+b"x",
                                  capture_output=True, check=True, timeout=10)
            self.assertEqual(json.loads(result.stdout),{"status":"invalid"})

    def test_pipe_and_aggregate_only(self):
        class Fake:
            returncode=0; args=['fixture']
            def communicate(self,input=None,timeout=None):
                self.input=input; self.timeout=timeout
                return (json.dumps({'status':'review_required','text':'cita ficticia'}).encode(),b'')
            def poll(self): return self.returncode
        fake=Fake()
        with tempfile.TemporaryDirectory() as directory, patch('agenda_nlu.stt_benchmark.subprocess.Popen',return_value=fake) as launch:
            with patch.dict(os.environ, {'USERPROFILE': directory, 'PATH': directory}):
                result=benchmark(wav(b'\x01\x00'*RATE),Path(directory),'cita ficticia',['cita'])
            self.assertEqual(result['status'],'ok')
            self.assertEqual(result['duration_seconds'],1.0)
            self.assertEqual(result['wer'],0)
            self.assertNotIn('cita',json.dumps(result))
            self.assertEqual(fake.input,wav(b'\x01\x00'*RATE))
            environment=launch.call_args.kwargs['env']
            self.assertEqual(environment['AGENDA_STT_MODEL'],directory)
            if os.name == 'nt':
                self.assertEqual(environment['USERPROFILE'], directory)
                self.assertEqual(environment['PATH'], '')
            self.assertEqual(benchmark(wav(b'\0\0'),Path(directory),'cita',cap=45)['status'],'invalid')
            self.assertEqual(launch.call_count,1)


if __name__=='__main__': unittest.main()
