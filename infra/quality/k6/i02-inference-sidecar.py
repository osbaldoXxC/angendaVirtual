"""Exercise the real local CPU encoder with deterministic synthetic weights."""

import json
from pathlib import Path
import sys
import time

import torch

from agenda_nlu.inference import infer_batch
from agenda_nlu.models import ModelConfig, RecurrentMultitask
from agenda_nlu.tokenizers import VocabularyConfig, build_from_train


def main(stop_file: Path) -> None:
    torch.set_num_threads(1)
    torch.set_num_interop_threads(1)
    torch.manual_seed(7)
    phrases = (
        "consulta la agenda de mañana para la revisión ficticia",
        "busca la reunión de prueba el próximo miércoles",
        "prepara una cita sintética con lugar y hora",
    )
    tokenizer = build_from_train(
        phrases, VocabularyConfig("word", "<pad>", "<unk>", (), 1, 128)
    )
    config = ModelConfig(len(tokenizer.vocabulary), tokenizer.pad_id, 5, 3, 32, 24, 1, 0)
    model = RecurrentMultitask(config, "gru").eval()
    tags = {"O": 0, "B-fecha": 1, "I-fecha": 2}
    # Keep generated BIO valid without replacing the encoder or forward pass.
    with torch.no_grad():
        model.tag_head.bias[0] = 10

    started = time.monotonic()
    cpu_start = time.process_time()
    count, slowest = 0, 0.0
    while not stop_file.exists():
        if time.monotonic() - started >= 300:
            raise TimeoutError("Synthetic inference exceeded five minutes")
        instant = time.perf_counter()
        result, = infer_batch(
            model, tokenizer, [phrases[count % len(phrases)]], tags,
            max_batch_size=1, max_sequence_length=128,
        )
        if result.intention_logits.shape != (5,) or result.spans:
            raise RuntimeError("Unexpected synthetic inference output")
        slowest = max(slowest, (time.perf_counter() - instant) * 1000)
        count += 1
        if count == 1:
            print("READY", flush=True)

    print(json.dumps({
        "inferences": count,
        "torchVersion": torch.__version__,
        "elapsedMs": round((time.monotonic() - started) * 1000),
        "cpuMs": round((time.process_time() - cpu_start) * 1000),
        "longestInferenceMs": round(slowest, 3),
    }), flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
