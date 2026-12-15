"""Export and compare a local weak model on validation only; never promote it.

ONNX is a candidate artifact for CPU batch-one, unpadded token sequences. The
caller is responsible for model provenance, validation isolation and activation.
"""
import hashlib
import json
import os
import tempfile
from pathlib import Path

import numpy as np
import torch
from torch import nn

from .weak_training import decode, load_artifact


class UnpaddedBatchOne(nn.Module):
    """Equivalent to packed inference only when every token is valid."""
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, words, chars):
        mask = (chars != 0).unsqueeze(-1)
        embedded = (self.model.chars(chars) * mask).sum(2) / mask.sum(2).clamp(min=1)
        encoded, _ = self.model.encoder(torch.cat((self.model.words(words), embedded), -1))
        return self.model.intent(encoded.mean(1)), self.model.bio(encoded)


def export_and_compare(model, examples, tags, output: Path, *, atol=1e-5, rtol=1e-5):
    """Export locally, then verify numerical and decoded parity before saving.

    examples is a nonempty sequence of (word_ids, character_ids), each batch 1
    without padded tokens; the caller must select validation, never test. The
    numerical tolerance is an engineering comparison, not a product threshold.
    """
    import onnx
    import onnxruntime as ort

    examples = tuple(examples)
    if not examples or len({words.shape[1] for words, _ in examples}) < 2:
        raise ValueError('At least two different validation sequence lengths are required')
    for words, chars in examples:
        if (not isinstance(words, torch.Tensor) or not isinstance(chars, torch.Tensor)
                or words.dtype != torch.long or chars.dtype != torch.long or words.ndim != 2
                or chars.ndim != 3 or words.shape[0] != 1 or chars.shape[:2] != words.shape
                or words.shape[1] < 1 or chars.shape[2] < 1 or torch.any(words <= 0)
                or torch.any((chars != 0).sum(2) == 0)):
            raise ValueError('Expected a single unpadded, nonempty token sequence')
    model.eval()
    wrapper = UnpaddedBatchOne(model).eval()
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as directory:
        candidate = Path(directory) / 'model.onnx'
        with torch.inference_mode():
            torch.onnx.export(wrapper, examples[0], str(candidate), input_names=['words','chars'],
                              output_names=['intent_logits','bio_logits'], opset_version=17,
                              dynamic_axes={'words':{1:'tokens'}, 'chars':{1:'tokens',2:'characters'},
                                            'bio_logits':{1:'tokens'}}, dynamo=False)
        onnx.checker.check_model(onnx.load(str(candidate)))
        session = ort.InferenceSession(str(candidate), providers=['CPUExecutionProvider'])
        max_error, tested = 0.0, []
        for words, chars in examples:
            mask = torch.ones_like(words, dtype=torch.bool)
            with torch.inference_mode():
                reference = model(words, chars, mask)
            result = session.run(None, {'words':words.numpy(), 'chars':chars.numpy()})
            for pytorch, exported in zip(reference, result):
                reference_array = pytorch.numpy()
                max_error = max(max_error, float(np.max(np.abs(reference_array-exported))))
                if not np.allclose(reference_array, exported, atol=atol, rtol=rtol):
                    raise ValueError('ONNX logits do not match PyTorch')
            if (int(reference[0].argmax()) != int(result[0].argmax()) or
                    decode(reference[1][0], tags) != decode(torch.from_numpy(result[1][0]), tags)):
                raise ValueError('ONNX decisions do not match PyTorch')
            tested.append(words.shape[1])
        data = candidate.read_bytes()
        output.write_bytes(data)
    return {'scope':'validation-only batch-one unpadded CPU parity; not activation approval',
            'examples':len(examples),'token_lengths':sorted(set(tested)),'atol':atol,'rtol':rtol,
            'max_absolute_error':max_error,'intent_and_bio_decisions_match':True,
            'onnx_sha256':hashlib.sha256(data).hexdigest(), 'opset':17,
            'torch':torch.__version__, 'onnx':onnx.__version__, 'onnxruntime':ort.__version__}


def validation_examples(model_path: Path, input_path: Path):
    """Read only validation records for parity; do not evaluate test examples."""
    model, tokenizer, chars, names, tags, _ = load_artifact(model_path)
    cmap = {char: i + 2 for i, char in enumerate(chars)}
    by_length = {}
    with input_path.open(encoding='utf-8-sig') as source:
        for line in source:
            row = json.loads(line)
            if row.get('split') != 'validation':
                continue
            tokens = tokenizer.encode(row['text'])
            if not tokens or len(tokens) > 96 or any(len(t.text) > 64 for t in tokens):
                continue
            width = max(len(t.text) for t in tokens)
            words = torch.tensor([[t.token_id for t in tokens]], dtype=torch.long)
            character_ids = torch.zeros((1,len(tokens),width), dtype=torch.long)
            for index, token in enumerate(tokens):
                character_ids[0,index,:len(token.text)] = torch.tensor([cmap.get(c,1) for c in token.text])
            by_length.setdefault(len(tokens), (words, character_ids))
    if len(by_length) < 2:
        raise ValueError('Validation must contain at least two token lengths')
    lengths = sorted(by_length)
    # Cover a bounded, deterministic spread; no test-derived selection.
    selected = sorted(set((lengths[0], lengths[len(lengths)//2], lengths[-1])))
    return model, tags, [by_length[length] for length in selected]


def main():
    root = Path(os.environ['LOCALAPPDATA']) / 'AgendaVirtual' / 'ML' / 'weak'
    artifact = root
    model, tags, examples = validation_examples(artifact, root / 'training.jsonl')
    report = export_and_compare(model, examples, tags, root / 'model.onnx')
    report['model_metadata_sha256'] = hashlib.sha256((artifact / 'metadata.json').read_bytes()).hexdigest()
    target = Path(__file__).resolve().parents[4] / 'docs/ml/EVIDENCIA-ONNX-LOCAL.json'
    target.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
