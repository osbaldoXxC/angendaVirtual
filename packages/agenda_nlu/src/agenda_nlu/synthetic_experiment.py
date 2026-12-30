"""Small, explicitly invoked synthetic CPU experiment; never reads the pilot.

Five seeds and fixed synthetic template families below define this test, not an
approved experimental protocol or deployable model. No weights are persisted.
"""
from dataclasses import dataclass
from hashlib import sha256
import json
import platform
import statistics
from pathlib import Path

import torch

from .bio_alignment import EntitySpan, bio_ids_to_spans, spans_to_bio_ids
from .models import ModelConfig
from .tokenizers import VocabularyConfig, build_from_train
from .training_components import BatchConfig, LabeledExample, LossConfig, collate_train
from .training_loop import LoopConfig, ValidationExample, train_from_scratch
from .training_step import TrainingStepConfig


SEEDS = (101, 202, 303, 404, 505)  # Fixed for this synthetic run only.
INTENTS = {"crear": 0, "consultar": 1, "cancelar": 2}
TAGS = {"O": 0, "B-EVENT": 1, "I-EVENT": 2}
VALUES = ("reunion interna", "revision trimestral", "consulta medica", "auditoria legal")
TEMPLATES = {
    "crear": (("train", "agenda {event}"), ("train", "crea {event}"), ("train", "registra {event}"),
              ("validation", "anota {event}"), ("test", "programa {event}")),
    "consultar": (("train", "consulta {event}"), ("train", "muestra {event}"), ("train", "busca {event}"),
                  ("validation", "verifica {event}"), ("test", "revisa {event}")),
    "cancelar": (("train", "cancela {event}"), ("train", "suspende {event}"), ("train", "anula {event}"),
                 ("validation", "detiene {event}"), ("test", "elimina {event}")),
}


@dataclass(frozen=True)
class Example:
    group: str
    split: str
    text: str
    intent: str
    span: EntitySpan


def synthetic_examples() -> tuple[Example, ...]:
    """Generate deterministic fictitious records; template families never cross splits."""
    rows = []
    for intent, templates in TEMPLATES.items():
        for index, (split, template) in enumerate(templates):
            for value in VALUES:
                text = template.format(event=value)
                start = text.index(value)
                rows.append(Example(f"{intent}-{index}", split, text, intent, EntitySpan(start, start + len(value), "EVENT")))
    return tuple(rows)


def _evaluate(model, rows, tokenizer):
    intent_correct = token_correct = token_total = invalid = tp = predicted_count = reference_count = 0
    for row in rows:
        tokens = tokenizer.encode(row.text)
        ids = tuple(token.token_id for token in tokens)
        expected = spans_to_bio_ids(row.text, tokens, (row.span,), TAGS)
        batch = collate_train([LabeledExample("train", ids, INTENTS[row.intent], expected)],
                              BatchConfig(len(tokenizer.vocabulary), tokenizer.pad_id, len(INTENTS), len(TAGS), 16, 1))
        with torch.inference_mode():
            output = model(batch.token_ids, batch.token_mask)
        intent_correct += int(output.intention_logits.argmax(-1).item() == INTENTS[row.intent])
        labels = output.tag_logits[0].argmax(-1).tolist()
        token_correct += sum(a == b for a, b in zip(labels, expected))
        token_total += len(expected)
        reference_count += 1
        try:
            spans = bio_ids_to_spans(row.text, tokens, labels, TAGS)
        except ValueError:
            invalid += 1
            continue
        predicted_count += len(spans)
        tp += int(row.span in spans)
    return {"examples": len(rows), "intent_accuracy": intent_correct / len(rows),
            "bio_token_accuracy": token_correct / token_total, "bio_tokens": token_total,
            "invalid_bio_sequences": invalid, "entity_exact_true_positive": tp,
            "entity_expected": reference_count, "entity_predicted": predicted_count,
            "entity_exact_f1": 2 * tp / (reference_count + predicted_count)}


def run_experiment() -> dict:
    """Train five independent BiGRUs and evaluate validation and held-out test.

    One fixed configuration; validation loss chooses the epoch within each run.
    Test is evaluated only after that run's epoch is fixed and is never used to
    choose configurations or seeds. Fails rather than omitting a run.
    """
    rows = synthetic_examples()
    groups = {split: {row.group for row in rows if row.split == split} for split in ("train", "validation", "test")}
    if any(groups[a] & groups[b] for a, b in (("train", "validation"), ("train", "test"), ("validation", "test"))):
        raise ValueError("Template groups overlap")
    tokenizer = build_from_train((row.text for row in rows if row.split == "train"),
                                 VocabularyConfig("word", "<pad>", "<unk>", (), 1, 128))
    def encode(row):
        tokens = tokenizer.encode(row.text)
        return tuple(token.token_id for token in tokens), spans_to_bio_ids(row.text, tokens, (row.span,), TAGS)
    train, validation = [], []
    for row in rows:
        if row.split == "test":
            continue
        ids, tags = encode(row)
        if row.split == "train":
            train.append(LabeledExample("train", ids, INTENTS[row.intent], tags))
        else:
            validation.append(ValidationExample("validation", ids, INTENTS[row.intent], tags))
    model_config = ModelConfig(len(tokenizer.vocabulary), tokenizer.pad_id, len(INTENTS), len(TAGS), 12, 12, 1, 0.1)
    batch_config = BatchConfig(len(tokenizer.vocabulary), tokenizer.pad_id, len(INTENTS), len(TAGS), 16, 12)
    step = TrainingStepConfig(LossConfig(1.0, 1.0), 1.0, True)
    old_threads = torch.get_num_threads()
    results = []
    try:
        torch.set_num_threads(1)
        for seed in SEEDS:
            config = LoopConfig(seed, 12, 12, 4, 0.01, 0.0001, step)
            trained = train_from_scratch("bigru", model_config, batch_config, config, train, validation)
            validation_metrics = _evaluate(trained.model, [row for row in rows if row.split == "validation"], tokenizer)
            test_metrics = _evaluate(trained.model, [row for row in rows if row.split == "test"], tokenizer)
            results.append({"seed": seed, "epochs": len(trained.history), "best_epoch": trained.best_epoch,
                            "best_validation_loss": trained.history[trained.best_epoch - 1].validation_loss,
                            "validation": validation_metrics, "test": test_metrics})
    finally:
        torch.set_num_threads(old_threads)
    metrics = ("intent_accuracy", "bio_token_accuracy", "entity_exact_f1")
    aggregate = {split: {metric: {"mean": statistics.fmean(item[split][metric] for item in results),
                                  "population_std": statistics.pstdev(item[split][metric] for item in results),
                                  "min": min(item[split][metric] for item in results),
                                  "max": max(item[split][metric] for item in results)} for metric in metrics}
                 for split in ("validation", "test")}
    canonical = json.dumps([(row.group, row.split, row.text, row.intent, row.span.start, row.span.end)
                            for row in rows], ensure_ascii=False, separators=(",", ":"))
    return {"scope": "synthetic-only; not approved or deployable", "architecture": "bigru", "device": "cpu",
            "synthetic_dataset_sha256": sha256(canonical.encode("utf-8")).hexdigest(),
            "split_counts": {split: sum(row.split == split for row in rows) for split in groups},
            "template_group_counts": {split: len(items) for split, items in groups.items()},
            "seeds": list(SEEDS), "torch_version": str(torch.__version__), "python_version": platform.python_version(),
            "platform": platform.platform(), "threads": 1, "tokenizer": "word; vocabulary fitted on train only",
            "vocabulary_size": len(tokenizer.vocabulary),
            "configuration": {"embedding_size": 12, "hidden_size": 12, "layers": 1, "dropout": 0.1,
                              "epochs_max": 12, "batch_size": 12, "patience": 4, "learning_rate": 0.01,
                              "weight_decay": 0.0001, "gradient_clip": 1.0},
            "selection": "best validation loss per seed; test never used for selection",
            "runs": results, "aggregate": aggregate}


def main() -> None:
    import argparse
    parser = argparse.ArgumentParser(description="Run synthetic CPU experiment and write only aggregate metrics")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    report = run_experiment()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
