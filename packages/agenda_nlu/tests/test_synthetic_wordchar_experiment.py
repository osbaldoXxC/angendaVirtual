import tempfile
import unittest
from pathlib import Path
import numpy as np
import torch
from agenda_nlu.synthetic_wordchar_experiment import (WordCharacterBiGRU, decode, examples, infer_text, load_artifact,
                                                       prepare, save_artifact, TAGS, VALUES)

class WordCharExperimentTest(unittest.TestCase):
    def test_split_values_and_multiple_offsets(self):
        rows = examples()
        tokenizer, chars, groups = prepare(rows)
        self.assertGreaterEqual(sum(r.split == 'train' for r in rows), 500)
        self.assertTrue(all(len(row.spans) == 4 for row in rows))
        self.assertEqual({k: len(v) for k, v in groups.items()}, {'train': 18, 'validation': 6, 'test': 6})
        self.assertEqual(len(set(VALUES['train']['PERSON']) & set(VALUES['test']['PERSON'])), 0)
        self.assertTrue(chars)
        self.assertEqual(tokenizer.encode('cordova')[0].token_id, tokenizer.unknown_id)

    def test_constrained_decode_and_safe_artifact_inference(self):
        logits = torch.zeros((2, len(TAGS)))
        logits[0, TAGS['I-PERSON']] = 10
        logits[1, TAGS['I-PERSON']] = 10
        result = decode(logits)
        self.assertNotEqual(result[0], TAGS['I-PERSON'])
        tokenizer, chars, _ = prepare(examples())
        model = WordCharacterBiGRU(len(tokenizer.vocabulary), len(chars)).eval()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            save_artifact(model, tokenizer, chars, {'temperature': 1.0}, path)
            output = infer_text(path, 'crea una cita con ana lopez')
            self.assertEqual(output['status'], 'experimental_candidate')
            self.assertIn('entities', output)
            (path / 'tensors.npz').write_bytes(b'not an npz')
            with self.assertRaises((ValueError, OSError)):
                load_artifact(path)
