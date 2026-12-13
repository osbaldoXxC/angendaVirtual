"""Local FP32 versus dynamic INT8 CPU measurements; no model publication.

Timings are observations, not quality gates or deployment approval. Only the
intent and tag linear heads are quantized; the encoder remains FP32. The caller
must authorize inputs and independently establish evaluation protocol.
"""
from collections.abc import Sequence
from copy import deepcopy
from dataclasses import dataclass
from platform import machine, processor
from time import perf_counter_ns

import torch

from .models import ModelOutput, RecurrentMultitask, TransformerMultitask
from .tokenizers import FrozenTokenizer


@dataclass(frozen=True)
class CpuComparison:
    engine: str
    torch_version: str
    cpu_architecture: str
    cpu_processor: str
    intraop_threads: int
    warmups: int
    repetitions: int
    fp32_latency_ns: tuple[int, ...]
    int8_latency_ns: tuple[int, ...]
    examples: int
    valid_tokens: int
    intent_disagreements: int
    bio_token_disagreements: int
    bio_sequence_disagreements: int
    quantized_modules: tuple[str, ...]


def compare_cpu_int8(model: RecurrentMultitask | TransformerMultitask, tokenizer: FrozenTokenizer,
                     texts: Sequence[str], *, engine: str, warmups: int, repetitions: int,
                     max_batch_size: int, max_sequence_length: int) -> CpuComparison:
    """Measure two in-memory copies on one batch and compare argmax labels.

    Latency samples measure forward calls only, not tokenization or conversion.
    BIO disagreement counts are raw token labels, not a claim of valid BIO spans.
    PyTorch's quantized engine is process-global; concurrent use is unsupported.
    """
    if (not isinstance(model, (RecurrentMultitask, TransformerMultitask)) or
            not isinstance(tokenizer, FrozenTokenizer)):
        raise TypeError("An AgendaNLU model and frozen tokenizer are required")
    if (not isinstance(engine, str) or engine == "none" or engine not in torch.backends.quantized.supported_engines):
        raise ValueError("Requested quantization engine is unavailable")
    if (type(warmups) is not int or warmups < 0 or type(repetitions) is not int or repetitions <= 0 or
            type(max_batch_size) is not int or max_batch_size <= 0 or
            type(max_sequence_length) is not int or max_sequence_length <= 0 or
            isinstance(texts, (str, bytes)) or not isinstance(texts, Sequence) or
            not texts or len(texts) > max_batch_size):
        raise ValueError("Explicit valid run and batch limits are required")
    if (model.config.vocab_size != len(tokenizer.vocabulary) or model.config.pad_id != tokenizer.pad_id or
            any(parameter.device.type != "cpu" for parameter in model.parameters())):
        raise ValueError("Model must be on CPU and match the tokenizer")
    encoded = []
    for text in texts:
        if not isinstance(text, str):
            raise ValueError("Each input must be text")
        tokens = tokenizer.encode(text)
        if not tokens or len(tokens) > max_sequence_length:
            raise ValueError("Each input must fit the sequence limit")
        encoded.append(tokens)
    width = max(map(len, encoded))
    token_ids = torch.full((len(encoded), width), tokenizer.pad_id, dtype=torch.long)
    mask = torch.zeros((len(encoded), width), dtype=torch.bool)
    for index, tokens in enumerate(encoded):
        token_ids[index, :len(tokens)] = torch.tensor([token.token_id for token in tokens], dtype=torch.long)
        mask[index, :len(tokens)] = True
    previous_engine = torch.backends.quantized.engine
    try:
        torch.backends.quantized.engine = engine
        fp32 = deepcopy(model).eval()
        try:
            int8 = torch.ao.quantization.quantize_dynamic(deepcopy(fp32), {"intent_head", "tag_head"},
                                                           dtype=torch.qint8, inplace=False).eval()
        except (RuntimeError, ImportError, NotImplementedError, AttributeError) as error:
            raise RuntimeError("Dynamic INT8 conversion is unavailable for this engine") from error
        converted = tuple(name for name, module in int8.named_modules()
                          if isinstance(module, torch.ao.nn.quantized.dynamic.Linear))
        if set(converted) != {"intent_head", "tag_head"}:
            raise RuntimeError("Dynamic INT8 conversion did not quantize both heads")
        def check(output: ModelOutput) -> None:
            if (not isinstance(output, ModelOutput) or
                    output.intention_logits.shape != (len(encoded), model.config.intention_count) or
                    output.tag_logits.shape != (len(encoded), width, model.config.tag_count) or
                    not torch.equal(output.token_mask, mask) or
                    not torch.isfinite(output.intention_logits).all().item() or
                    not torch.isfinite(output.tag_logits).all().item()):
                raise ValueError("Invalid or non-finite model output")
        with torch.inference_mode():
            try:
                for _ in range(warmups):
                    check(fp32(token_ids, mask))
                    check(int8(token_ids, mask))
                fp_times, int_times = [], []
                for _ in range(repetitions):
                    start = perf_counter_ns()
                    fp_output = fp32(token_ids, mask)
                    fp_times.append(perf_counter_ns() - start)
                    check(fp_output)
                    start = perf_counter_ns()
                    int_output = int8(token_ids, mask)
                    int_times.append(perf_counter_ns() - start)
                    check(int_output)
            except (RuntimeError, NotImplementedError) as error:
                raise RuntimeError("CPU inference is unavailable for the requested INT8 engine or model") from error
        intent_diff = fp_output.intention_logits.argmax(-1) != int_output.intention_logits.argmax(-1)
        tag_diff = (fp_output.tag_logits.argmax(-1) != int_output.tag_logits.argmax(-1)) & mask
        return CpuComparison(engine, str(torch.__version__), machine(), processor(), torch.get_num_threads(),
                             warmups, repetitions, tuple(fp_times), tuple(int_times), len(encoded),
                             int(mask.sum().item()), int(intent_diff.sum().item()), int(tag_diff.sum().item()),
                             int(tag_diff.any(dim=1).sum().item()), converted)
    finally:
        torch.backends.quantized.engine = previous_engine
