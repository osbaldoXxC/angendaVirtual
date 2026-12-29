"""Real opt-in regression and cost experiment; development validation only."""
import hashlib
import json
import os
import platform
import statistics
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from agenda_nlu import arm_profile, clock_turn, crf_inference
from agenda_nlu.clock_challenger import DIAGNOSTICS
from agenda_nlu.integral_turn import components, interpret_with, model_files, predictors
from agenda_nlu.subword_turn import load_predictor
from agenda_nlu.pilot import digest

ROOT = arm_profile.ROOT


class ClockOptimizedTest(unittest.TestCase):
    @unittest.skipUnless(os.environ.get("AGENDA_CLOCK_PROFILE") == "1", "opt-in local artifacts required")
    def test_parity_and_cost(self):
        import onnxruntime
        report = json.loads((ROOT / 'docs/ml/EVIDENCIA-SISTEMA-HORA.json').read_text(encoding='utf-8'))
        specs = components()
        validation_sha = specs['primary']['validation_sha256']
        self.assertTrue(all(spec['validation_sha256'] == validation_sha for spec in specs.values()))
        primary = specs['primary']
        path = ROOT / 'ml/artifacts/frame-cycles' / ('development-' + primary['input_sha256'][:16] + '.jsonl')
        rows = arm_profile.validation_rows(path, primary['input_sha256'], validation_sha)
        samples = [row['text'] for row in rows] + [text for text, _ in DIAGNOSTICS]
        self.assertEqual(len(samples), 143)
        raw = clock_turn.verified_decoder(report, ROOT / 'ml/artifacts')
        folder, spec = model_files(ROOT / 'ml/artifacts', 'creation', specs['creation'])
        with self.assertRaises(ValueError):
            load_predictor(folder, spec, int8=True, _clock_creation_raw=b'invalid')
        with self.assertRaises(ValueError):
            load_predictor(folder, spec, int8=False, _clock_creation_raw=raw)
        old_sha = specs['creation']['crf_sha256']
        calls = {'old': 0, 'new': 0}
        original = crf_inference.with_crf_entities
        def counted(text, result, decoder, *args, **kwargs):
            key = digest(decoder)
            if key == old_sha:
                calls['old'] += 1
            elif key == clock_turn.CRF_SHA:
                calls['new'] += 1
            return original(text, result, decoder, *args, **kwargs)
        with patch.object(crf_inference, 'with_crf_entities', counted), patch.object(clock_turn, 'with_crf_entities', counted):
            old = clock_turn.replace_creation(predictors(ROOT / 'ml/artifacts'), raw)
            new = clock_turn.candidate_models(ROOT / 'ml/artifacts')
            previous, optimized = clock_turn.refined(old), clock_turn.refined(new)
            def infer(models, refined, text):
                return interpret_with(text, models, refined)
            infer(old, previous, samples[0]); infer(new, optimized, samples[0])
            outputs, timings, counts = {}, {}, {}
            for label, models, refined in [('before', old, previous), ('after', new, optimized)]:
                calls.update(old=0, new=0)
                elapsed, result = [], []
                for text in samples:
                    start = time.perf_counter_ns()
                    result.append(infer(models, refined, text))
                    elapsed.append((time.perf_counter_ns() - start) / 1e6)
                outputs[label] = result
                timings[label] = {'median_ms': statistics.median(elapsed),
                                  'p95_nearest_rank_ms': sorted(elapsed)[int(len(elapsed)*.95+0.999999)-1],
                                  'total_ms': sum(elapsed)}
                counts[label] = dict(calls)
        hashes = {name: [hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False,
                    separators=(',', ':'), allow_nan=False).encode('utf-8')).hexdigest() for value in values]
                  for name, values in outputs.items()}
        changed = sum(a != b for a, b in zip(hashes['before'], hashes['after']))
        self.assertEqual(changed, 0)
        self.assertGreater(counts['before']['old'], 0)
        self.assertEqual(counts['after']['old'], 0)
        self.assertEqual(counts['before']['new'], counts['after']['new'])
        source_files = ['packages/agenda_nlu/src/agenda_nlu/clock_turn.py',
                        'packages/agenda_nlu/src/agenda_nlu/subword_turn.py',
                        'packages/agenda_nlu/tests/test_clock_optimized.py']
        evidence = {'scope': 'Experimental clock INT8, 139 development validation examples and four synthetic diagnostics; no test or holdout.',
                    'validation_sha256': validation_sha, 'diagnostic_text_sha256': [digest(text.encode('utf-8')) for text, _ in DIAGNOSTICS],
                    'samples': len(samples), 'changed_outputs': changed, 'output_sha256': hashes,
                    'crf_invocations_by_decoder': counts, 'timings': timings,
                    'source_sha256_lf': {file: digest((ROOT/file).read_bytes().replace(b'\r\n', b'\n')) for file in source_files},
                    'artifact_components': specs, 'clock_crf_sha256': clock_turn.CRF_SHA,
                    'environment': {'platform': platform.platform(), 'machine': platform.machine(), 'python': platform.python_version(), 'onnxruntime': onnxruntime.__version__, 'onnx_intra_op_threads': 1},
                    'method': 'Preloaded models and identical 143 samples, one warmup per model, sequential before then after, whole interpret_with including refinement; process wall timings exclude loading. CRF counts include all calls to each specialist decoder. Single local run, no statistical or production performance claim.',
                    'activated': False, 'test_evaluated': False, 'holdout_evaluated': False,
                    'command': 'AGENDA_CLOCK_PROFILE=1 PYTHONPATH=packages/agenda_nlu/src python -m unittest discover -s packages/agenda_nlu/tests -p test_clock_optimized.py'}
        (ROOT/'docs/ml/EVIDENCIA-COSTE-HORA.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')


if __name__ == '__main__':
    unittest.main()
