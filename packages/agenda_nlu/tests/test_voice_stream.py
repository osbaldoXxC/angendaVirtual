import json
import struct
import unittest
from agenda_nlu.temporal_dialogue import TemporalScope
from agenda_nlu.voice_stream import RATE, CHUNK_LIMIT, transcribe_pcm_wav

SCOPE = TemporalScope(*('00000000-0000-0000-0000-000000000001',) * 4)


def wav(pcm):
    return struct.pack('<4sI4s4sIHHIIHH4sI', b'RIFF', len(pcm)+36, b'WAVE', b'fmt ', 16,
                       1, 1, RATE, RATE*2, 2, 16, b'data', len(pcm)) + pcm


class DummyRecognizer:
    def __init__(self):
        self.parts = []
        self.reset = False
    def AcceptWaveform(self, data):
        self.parts.append(data)
        return False
    def FinalResult(self):
        return json.dumps({'text':'cita ficticia'})
    def Reset(self):
        self.reset = True


class VoiceStreamTest(unittest.TestCase):
    def test_chunked_audio_is_only_unratified_text_and_reset(self):
        rec = DummyRecognizer()
        payload = wav(b'\x00\x00\x01\x00')
        result = transcribe_pcm_wav(SCOPE, (payload[:17], payload[17:45], payload[45:]),
                                    create=lambda: rec, active=lambda: True, clock=lambda: 0)
        self.assertEqual(result.status, 'review_required')
        self.assertEqual(result.review.text, 'cita ficticia')
        self.assertIsNone(result.review.unresolved)
        self.assertEqual(b''.join(rec.parts), b'\x00\x00\x01\x00')
        self.assertTrue(rec.reset)

    def test_length_mismatch_and_revocation_fail_closed(self):
        rec = DummyRecognizer()
        self.assertEqual(transcribe_pcm_wav(SCOPE, [wav(b'\0\0')[:-1]], create=lambda: rec,
                          active=lambda: True, clock=lambda: 0).status, 'invalid')
        self.assertTrue(rec.reset)
        self.assertEqual(transcribe_pcm_wav(SCOPE, [wav(b'\0\0')], create=DummyRecognizer,
                          active=lambda: False, clock=lambda: 0).status, 'unavailable')
        self.assertEqual(transcribe_pcm_wav(SCOPE, [b'x' * (CHUNK_LIMIT+1)], create=DummyRecognizer,
                          active=lambda: True, clock=lambda: 0).status, 'invalid')

    def test_timeout_or_bad_recognition_never_returns_review(self):
        times = iter((0, 61))
        self.assertEqual(transcribe_pcm_wav(SCOPE, [wav(b'\0\0')], create=DummyRecognizer,
                          active=lambda: True, clock=lambda: next(times)).status, 'unavailable')
        class Bad(DummyRecognizer):
            def FinalResult(self): return '{bad'
        outcome = transcribe_pcm_wav(SCOPE, [wav(b'\0\0')], create=Bad, active=lambda: True, clock=lambda: 0)
        self.assertEqual(outcome.status, 'unavailable')
        self.assertIsNone(outcome.review)


if __name__ == '__main__':
    unittest.main()
