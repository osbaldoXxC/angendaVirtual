"""Contract checks with doubles, not measurements of an actual TTS engine."""
import hashlib
import json
import unittest

from agenda_nlu.piper_benchmark import Artifact, LicenseEvidence, Synthesis, benchmark


def artifact(value):
    return Artifact(value, hashlib.sha256(value).hexdigest())


def inputs(host):
    return dict(engine=artifact(b'engine'), voice=artifact(b'voice'),
                config=artifact(b'config'),
                engine_license=LicenseEvidence('engine audit', artifact(b'engine license')),
                voice_license=LicenseEvidence('voice audit', artifact(b'voice license')),
                host_audit='local host audit', host=host)


class PiperBenchmarkTests(unittest.TestCase):
    def test_fixed_inputs_report_and_audio_disposal(self):
        buffers = []
        calls = []

        def host(phrase, engine, voice, config, max_bytes, max_seconds):
            calls.append((phrase, engine, voice, config, max_bytes, max_seconds))
            audio = bytearray(b'fictional audio')
            buffers.append(audio)
            return Synthesis(audio, 1.0, 0.0, 123, 'host process')

        report = benchmark(**inputs(host))
        self.assertEqual(len(calls), 3)
        self.assertTrue(all(call[1:4] == (b'engine', b'voice', b'config') for call in calls))
        self.assertEqual([case['case'] for case in report['cases']], ['negacion', 'horario', 'nombres'])
        self.assertTrue(all(case['real_time_factor'] >= 0 for case in report['cases']))
        self.assertTrue(all(not buffer for buffer in buffers))
        self.assertNotIn('fictional audio', json.dumps(report))
        self.assertNotEqual(report['license_evidence']['engine'], report['license_evidence']['voice'])

    def test_hash_mismatch_rejected_before_host(self):
        def host(*args):
            self.fail('host must not run')

        for field in ('engine', 'voice', 'config'):
            with self.subTest(field=field):
                arguments = inputs(host)
                arguments[field] = Artifact(b'tampered', '0' * 64)
                with self.assertRaises(ValueError):
                    benchmark(**arguments)

    def test_license_evidence_required_independently(self):
        arguments = inputs(lambda *args: None)
        arguments['voice_license'] = LicenseEvidence('', artifact(b'license'))
        with self.assertRaises(ValueError):
            benchmark(**arguments)

    def test_invalid_result_is_discarded(self):
        audio = bytearray(b'too long')
        arguments = inputs(lambda *args: Synthesis(audio, 61, 0, 10, 'process'))
        with self.assertRaises(ValueError):
            benchmark(**arguments)
        self.assertFalse(audio)
