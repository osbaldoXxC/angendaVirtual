import unittest
from unittest.mock import patch
import torch
from agenda_nlu.cpu_benchmark import compare_cpu_int8
from agenda_nlu.models import ModelConfig, create_model
from agenda_nlu.tokenizers import VocabularyConfig, build_from_train


class CpuBenchmarkTest(unittest.TestCase):
    def setUp(self):
        self.tokenizer = build_from_train(["mañana hoy"], VocabularyConfig("word", "<pad>", "<unk>", (), 1, 10))
        self.model = create_model("bigru", ModelConfig(len(self.tokenizer.vocabulary), 0, 2, 3, 4, 3, 1, 0.0))
        self.engine = next((engine for engine in torch.backends.quantized.supported_engines if engine != "none"), None)

    def test_real_cpu_comparison_keeps_model_and_engine(self):
        if self.engine is None:
            self.skipTest("No dynamic quantization engine available")
        self.model.train()
        previous_engine = torch.backends.quantized.engine
        before = {key: value.clone() for key, value in self.model.state_dict().items()}
        result = compare_cpu_int8(self.model, self.tokenizer, ["mañana hoy", "hoy"], engine=self.engine,
                                  warmups=1, repetitions=2, max_batch_size=2, max_sequence_length=3)
        self.assertEqual((len(result.fp32_latency_ns), len(result.int8_latency_ns)), (2, 2))
        self.assertTrue(all(value > 0 for value in result.fp32_latency_ns + result.int8_latency_ns))
        self.assertEqual((result.examples, result.valid_tokens), (2, 3))
        self.assertLessEqual(result.intent_disagreements, 2)
        self.assertLessEqual(result.bio_token_disagreements, 3)
        self.assertEqual(set(result.quantized_modules), {"intent_head", "tag_head"})
        self.assertEqual(torch.backends.quantized.engine, previous_engine)
        self.assertTrue(self.model.training)
        for key, value in self.model.state_dict().items():
            self.assertTrue(torch.equal(value, before[key]))

    def test_rejects_unavailable_engine_and_restores_after_failure(self):
        with self.assertRaises(ValueError):
            compare_cpu_int8(self.model, self.tokenizer, ["hoy"], engine="missing", warmups=0, repetitions=1,
                             max_batch_size=1, max_sequence_length=2)
        if self.engine is not None:
            previous_engine = torch.backends.quantized.engine
            with patch("torch.ao.quantization.quantize_dynamic", side_effect=RuntimeError("unavailable")):
                with self.assertRaises(RuntimeError):
                    compare_cpu_int8(self.model, self.tokenizer, ["hoy"], engine=self.engine, warmups=0,
                                     repetitions=1, max_batch_size=1, max_sequence_length=2)
            self.assertEqual(torch.backends.quantized.engine, previous_engine)
