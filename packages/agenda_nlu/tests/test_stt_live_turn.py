import io
import json
import unittest

from agenda_nlu.stt_live_turn import recognize


class Recognizer:
    def __init__(self):
        self.accepted = 0
        self.reset = False

    def AcceptWaveform(self, audio):
        self.accepted += len(audio)
        return False

    def PartialResult(self):
        return '{"partial":"agenda mañana"}'

    def FinalResult(self):
        return json.dumps({
            "text": "agenda mañana",
            "result": [{"word": "agenda", "conf": 0.92}, {"word": "mañana", "conf": 0.97}],
        })

    def Reset(self):
        self.reset = True


class LiveSttTest(unittest.TestCase):
    def test_partial_precedes_final_and_deduplicates_updates(self):
        recognizer = Recognizer()
        partials = []
        final = recognize(io.BytesIO(b"\x01\x00" * 16000), lambda: recognizer, partials.append)
        self.assertEqual(partials, [{"status": "partial", "text": "agenda mañana"}])
        self.assertEqual(final, {
            "status": "review_required", "text": "agenda mañana", "confidence": 0.92,
        })
        self.assertEqual(recognizer.accepted, 32000)
        self.assertTrue(recognizer.reset)

    def test_odd_or_oversized_pcm_never_produces_a_final_transcript(self):
        for payload in (b"\x01", b"\x01\x00" * (60 * 16000 + 1)):
            with self.subTest(size=len(payload)):
                recognizer = Recognizer()
                final = recognize(io.BytesIO(payload), lambda: recognizer, lambda _: None)
                self.assertEqual(final, {"status": "invalid"})
                self.assertTrue(recognizer.reset)
