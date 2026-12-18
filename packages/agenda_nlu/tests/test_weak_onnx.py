import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
import torch
from agenda_nlu.weak_training import WeakModel
from agenda_nlu.weak_onnx import export_and_compare, export_ml06_bigru
from agenda_nlu.models import ModelConfig, RecurrentMultitask


@unittest.skipUnless(importlib.util.find_spec('onnx') and importlib.util.find_spec('onnxruntime') and importlib.util.find_spec('onnxscript'), 'ONNX dependencies unavailable')
class WeakOnnxTest(unittest.TestCase):
    def test_fixture_bigru_and_bilstm_dynamic_lengths(self):
        torch.manual_seed(7)
        tags = {'O':0, 'B-DATE':1, 'I-DATE':2}
        examples = [(torch.tensor([[2]]), torch.tensor([[[2, 3]]])),
                    (torch.tensor([[2, 3, 4]]), torch.tensor([[[2, 3, 0], [3, 0, 0], [4, 5, 6]]]))]
        with tempfile.TemporaryDirectory() as folder:
            for architecture in ('bigru', 'bilstm'):
                model = WeakModel(8, 8, 3, len(tags), architecture).eval()
                path = Path(folder) / (architecture + '.onnx')
                result = export_and_compare(model, examples, tags, path)
                self.assertTrue(path.is_file())
                self.assertEqual(result['token_lengths'], [1, 3])
                self.assertTrue(result['intent_and_bio_decisions_match'])


@unittest.skipUnless(importlib.util.find_spec('onnx') and importlib.util.find_spec('onnxruntime'), 'ONNX dependencies unavailable')
class Ml06OnnxTest(unittest.TestCase):
    def test_recurrent_bigru_dynamic_sequences_and_padding_guard(self):
        torch.manual_seed(101)
        model = RecurrentMultitask(ModelConfig(12, 0, 4, 5, 32, 24, 1, 0.1), 'gru')
        examples = [torch.tensor([[1]]), torch.tensor([[1, 2, 3, 4]])]
        with tempfile.TemporaryDirectory() as folder:
            fixture = Path(folder) / 'fixture.json'
            result = export_ml06_bigru(model, examples + examples, Path(folder) / 'candidate.onnx',
                                       fixture_path=fixture, fixture_all=True)
            self.assertEqual(len(json.loads(fixture.read_text())['cases']), 4)
            self.assertEqual(result['token_lengths'], [1, 4])
            self.assertLess(result['max_absolute_error'], 1e-5)
            with self.assertRaises(ValueError):
                export_ml06_bigru(model, examples + [torch.tensor([[1, 0]])], Path(folder) / 'bad.onnx')


if __name__ == '__main__':
    unittest.main()
