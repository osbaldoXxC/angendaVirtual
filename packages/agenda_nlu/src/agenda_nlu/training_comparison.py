"""Compare local NLU candidates on the frozen synthetic ML02 development split."""

import argparse
from dataclasses import asdict
from hashlib import sha256
import json
from pathlib import Path
import platform
from statistics import fmean, pstdev
from time import perf_counter

import torch

from .bio_alignment import EntitySpan, bio_ids_to_spans, spans_to_bio_ids
from .bpe_tokenizer import BpeConfig, build_bpe_from_train
from .models import ModelConfig
from .scope_policy import require_training_scope
from .semantic_catalog import load_catalog
from .tokenizers import VocabularyConfig, build_from_train
from .training_components import BatchConfig, LabeledExample, LossConfig, collate_train
from .training_loop import LoopConfig, ValidationExample, train_from_scratch
from .training_step import TrainingStepConfig
from .weak_classic import _load_development
from .weak_training import Record, SEEDS


MAX_WORDS = 96
BATCH_SIZE = 32
ARCHITECTURES = ("bigru", "bilstm", "transformer")


def _records(rows):
    return [
        Record(
            row["id"], row["text"], row["split"], row["group"], row["intent"],
            tuple(EntitySpan(span["start"], span["end"], span["label"]) for span in row["entities"]),
            row["source"],
        )
        for row in rows
    ]


def _tokenizer_report(tokenizer, validation, tags):
    lengths, unknown, unaligned = [], 0, 0
    for row in validation:
        tokens = tokenizer.encode(row.text)
        lengths.append(len(tokens))
        unknown += sum(token.token_id == tokenizer.unknown_id for token in tokens)
        try:
            spans_to_bio_ids(row.text, tokens, row.spans, tags)
        except ValueError:
            unaligned += 1
    vocabulary = {"tokens": tokenizer.vocabulary, "merges": getattr(tokenizer, "merges", ())}
    return {
        "config": asdict(tokenizer.config),
        "vocabulary_sha256": sha256(json.dumps(vocabulary, ensure_ascii=False).encode()).hexdigest(),
        "vocabulary_size": len(tokenizer.vocabulary),
        "validation_tokens": sum(lengths),
        "unknown_tokens": unknown,
        "mean_sequence_tokens": fmean(lengths),
        "max_sequence_tokens": max(lengths),
        "unaligned_examples": unaligned,
    }


def _encode(rows, tokenizer, intent_ids, tags):
    for row in rows:
        tokens = tokenizer.encode(row.text)
        ids = tuple(token.token_id for token in tokens)
        yield row, tokens, ids, intent_ids[row.intent], spans_to_bio_ids(row.text, tokens, row.spans, tags)


def _score(model, validation, batch_config, tags):
    correct = invalid = expected = proposed = hits = 0
    with torch.inference_mode():
        for offset in range(0, len(validation), BATCH_SIZE):
            chunk = validation[offset:offset + BATCH_SIZE]
            batch = collate_train(
                [LabeledExample("train", ids, intent, bio) for _, _, ids, intent, bio in chunk],
                batch_config,
            )
            output = model(batch.token_ids, batch.token_mask)
            correct += int((output.intention_logits.argmax(-1) == batch.intention_ids).sum())
            predicted = output.tag_logits.argmax(-1).tolist()
            for (row, tokens, _, _, _), tag_ids in zip(chunk, predicted, strict=True):
                gold = set(row.spans)
                expected += len(gold)
                try:
                    spans = set(bio_ids_to_spans(row.text, tokens, tag_ids[:len(tokens)], tags))
                except ValueError:
                    invalid += 1
                    continue
                proposed += len(spans)
                hits += len(spans & gold)
    return {
        "intent_accuracy": correct / len(validation),
        "exact_entity_micro_f1": 2 * hits / (expected + proposed) if expected + proposed else None,
        "invalid_bio_sequences": invalid,
    }


def _statistics(results, metric):
    values = [item[metric] for item in results if item[metric] is not None]
    return {"mean": fmean(values), "population_std": pstdev(values)} if values else None


def run(directory: Path) -> dict:
    """Fit three tokenizers on train and compare three architectures with a shared word tokenizer."""
    train_rows, validation_rows, provenance = _load_development(directory)
    train, valid = _records(train_rows), _records(validation_rows)
    require_training_scope(train)
    catalog = load_catalog(require_product_approval=True)
    intent_ids = {label: index for index, label in enumerate(sorted(catalog["intents"]))}
    labels = ["O"] + [start + label for label in sorted(catalog["entities"]) for start in ("B-", "I-")]
    tags = {label: index for index, label in enumerate(labels)}
    texts = [row.text for row in train]
    word = build_from_train(texts, VocabularyConfig("word", "<pad>", "<unk>", (), 1, 12000))
    character = build_from_train(texts, VocabularyConfig("character", "<pad>", "<unk>", (), 1, 12000))
    bpe = build_bpe_from_train(texts, BpeConfig("<pad>", "<unk>", (), 12000, 128, 2))
    tokenizer_report = {
        name: _tokenizer_report(tokenizer, valid, tags)
        for name, tokenizer in (("word", word), ("character", character), ("bpe", bpe))
    }
    labeled = [LabeledExample("train", ids, intent, bio) for _, _, ids, intent, bio in _encode(train, word, intent_ids, tags)]
    encoded = list(_encode(valid, word, intent_ids, tags))
    validation = [ValidationExample("validation", ids, intent, bio) for _, _, ids, intent, bio in encoded]
    sizes = (len(word.vocabulary), word.pad_id, len(intent_ids), len(tags))
    batch_config = BatchConfig(*sizes, MAX_WORDS, BATCH_SIZE)
    step = TrainingStepConfig(LossConfig(1.0, 1.0, intent_ids["OUT_OF_SCOPE"]), 1.0, True)
    loops = [LoopConfig(seed, 3, BATCH_SIZE, 2, 0.006, 0.0001, step) for seed in SEEDS]
    models = {}
    previous_threads = torch.get_num_threads()
    try:
        torch.set_num_threads(1)
        for architecture in ARCHITECTURES:
            dimensions = (4, 64, MAX_WORDS) if architecture == "transformer" else ()
            config = ModelConfig(*sizes, 32, 24, 1, 0.1, *dimensions)
            trials = []
            for loop in loops:
                start = perf_counter()
                result = train_from_scratch(architecture, config, batch_config, loop, labeled, validation)
                elapsed = perf_counter() - start
                metrics = _score(result.model, encoded, batch_config, tags)
                trials.append({
                    "seed": result.seed,
                    "best_epoch": result.best_epoch,
                    "validation_loss": result.history[result.best_epoch - 1].validation_loss,
                    "fit_seconds": elapsed,
                    "parameter_bytes": sum(p.numel() * p.element_size() for p in result.model.parameters()),
                    **metrics,
                })
            models[architecture] = {
                "config": asdict(config),
                "trials": trials,
                "statistics": {
                    key: _statistics(trials, key)
                    for key in ("validation_loss", "intent_accuracy", "exact_entity_micro_f1", "fit_seconds")
                },
            }
    finally:
        torch.set_num_threads(previous_threads)

    return {
        "scope": "Local agreement with weak synthetic labels on validation only",
        "source": provenance["source"],
        "reviewed_by_human": False,
        "assignment_sha256": provenance["assignment_sha256"],
        "training_sha256": provenance["training_sha256"],
        "train": len(train),
        "validation": len(valid),
        "seeds": list(SEEDS),
        "environment": {"torch": str(torch.__version__), "python": platform.python_version(),
                        "platform": platform.platform(), "machine": platform.machine(), "threads": 1},
        "training_config": asdict(loops[0]),
        "shared_model_tokenizer": "word",
        "tokenizers": tokenizer_report,
        "models": models,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, required=True, help="Local output directory from weak_pipeline.export")
    args = parser.parse_args()
    print(json.dumps(run(args.directory), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
