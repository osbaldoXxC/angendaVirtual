"""Fixed synthetic word-versus-character experiment; no pilot or pretrained weights.

Validation alone selects the representation; only then is the selected model
family evaluated on held-out template groups. No model artifacts are written.
"""
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
import json
import platform
import statistics
import torch

from .bio_alignment import EntitySpan, bio_ids_to_spans, spans_to_bio_ids
from .models import ModelConfig
from .tokenizers import VocabularyConfig, build_from_train
from .training_components import BatchConfig, LabeledExample, LossConfig, collate_train
from .training_loop import LoopConfig, ValidationExample, train_from_scratch
from .training_step import TrainingStepConfig

SEEDS = (101, 202, 303, 404, 505)
INTENTS = {label: index for index, label in enumerate(("crear", "consultar", "cancelar", "mover", "compartir"))}
ENTITIES = ("EVENT", "DATE", "PERSON")
TAGS = {label: index for index, label in enumerate(("O", "B-EVENT", "I-EVENT", "B-DATE", "I-DATE", "B-PERSON", "I-PERSON"))}
VALUES = (("EVENT", "reunion interna"), ("EVENT", "auditoria legal"), ("DATE", "lunes proximo"),
          ("DATE", "quince marzo"), ("PERSON", "laura mendez"), ("PERSON", "bruno soto"), (None, ""))
TEMPLATES = {
    "crear": ("crea {v} ahora", "crear {v} luego", "creacion de {v}", "creamos {v} hoy", "creando {v} pronto"),
    "consultar": ("consulta {v} ahora", "consultar {v} luego", "consulta de {v}", "consultamos {v} hoy", "consultando {v} pronto"),
    "cancelar": ("cancela {v} ahora", "cancelar {v} luego", "cancelacion de {v}", "cancelamos {v} hoy", "cancelando {v} pronto"),
    "mover": ("mueve {v} ahora", "mover {v} luego", "movemos {v} pronto", "moviendo {v} hoy", "movimiento de {v}"),
    "compartir": ("comparte {v} ahora", "compartir {v} luego", "compartido {v} pronto", "compartimos {v} hoy", "compartiendo {v} luego"),
}

@dataclass(frozen=True)
class Example:
    group: str
    split: str
    text: str
    intent: str
    span: EntitySpan | None


def make_examples() -> tuple[Example, ...]:
    rows = []
    for intent, templates in TEMPLATES.items():
        for index, template in enumerate(templates):
            split = "train" if index < 3 else "validation" if index == 3 else "test"
            for entity, value in VALUES:
                # Keep all spacing deterministic, including examples without entities.
                text = " ".join(template.format(v=value).split())
                start = text.index(value) if value else 0
                span = EntitySpan(start, start + len(value), entity) if entity else None
                rows.append(Example(f"{intent}-{index}", split, text, intent, span))
    return tuple(rows)


def _encoded(row, tokenizer):
    tokens = tokenizer.encode(row.text)
    return tuple(token.token_id for token in tokens), spans_to_bio_ids(row.text, tokens, (row.span,) if row.span else (), TAGS)


def _evaluate(model, rows, tokenizer, batch_config):
    intent = {label: {"support": 0, "correct": 0} for label in INTENTS}
    entities = {label: {"support": 0, "predicted": 0, "true_positive": 0} for label in ENTITIES}
    invalid = token_correct = token_total = 0
    for row in rows:
        tokens = tokenizer.encode(row.text)
        ids, expected = _encoded(row, tokenizer)
        batch = collate_train([LabeledExample("train", ids, INTENTS[row.intent], expected)], batch_config)
        with torch.inference_mode():
            result = model(batch.token_ids, batch.token_mask)
        intent[row.intent]["support"] += 1
        intent[row.intent]["correct"] += int(result.intention_logits.argmax(-1).item() == INTENTS[row.intent])
        predicted = result.tag_logits[0].argmax(-1).tolist()
        token_correct += sum(a == b for a, b in zip(predicted, expected))
        token_total += len(expected)
        if row.span:
            entities[row.span.entity_type]["support"] += 1
        try:
            spans = bio_ids_to_spans(row.text, tokens, predicted, TAGS)
        except ValueError:
            invalid += 1
            continue
        for span in spans:
            entities[span.entity_type]["predicted"] += 1
            if span == row.span:
                entities[span.entity_type]["true_positive"] += 1
    for count in intent.values():
        count["accuracy"] = count["correct"] / count["support"] if count["support"] else None
    for count in entities.values():
        denominator = count["support"] + count["predicted"]
        count["f1"] = 2 * count["true_positive"] / denominator if denominator else None
    support = sum(item["support"] for item in entities.values())
    predicted = sum(item["predicted"] for item in entities.values())
    tp = sum(item["true_positive"] for item in entities.values())
    return {"examples": len(rows), "intent_accuracy": sum(x["correct"] for x in intent.values()) / len(rows),
            "bio_token_accuracy": token_correct / token_total, "invalid_bio_sequences": invalid,
            "entity_exact_f1": 2 * tp / (support + predicted) if support + predicted else None,
            "by_intent": intent, "by_entity": entities}


def run_experiment():
    """Use fixed groups/configs/seeds; select by validation intent accuracy only.

    Ties select word deterministically. BIO invalid outputs count as no spans;
    their count is reported. Test evaluates all five seeds of the selected
    representation once after validation selection. No user data are read.
    """
    rows = make_examples()
    group_split = {}
    for row in rows:
        if row.group in group_split and group_split[row.group] != row.split:
            raise ValueError("A template family crossed partitions")
        group_split[row.group] = row.split
    if len({row.text for row in rows}) != len(rows):
        raise ValueError("Duplicate text across or within partitions")
    trained_by_kind = {}
    validation = {}
    old_threads = torch.get_num_threads()
    try:
        torch.set_num_threads(1)
        for kind in ("word", "character"):
            tokenizer = build_from_train((row.text for row in rows if row.split == "train"),
                                         VocabularyConfig(kind, "<pad>", "<unk>", (), 1, 128))
            batch = BatchConfig(len(tokenizer.vocabulary), 0, len(INTENTS), len(TAGS), 64, 24)
            model = ModelConfig(len(tokenizer.vocabulary), 0, len(INTENTS), len(TAGS), 12, 12, 1, 0.1)
            train, valid = [], []
            for row in rows:
                if row.split == "test":
                    continue
                ids, tags = _encoded(row, tokenizer)
                if row.split == "train":
                    train.append(LabeledExample("train", ids, INTENTS[row.intent], tags))
                else:
                    valid.append(ValidationExample("validation", ids, INTENTS[row.intent], tags))
            trained_by_kind[kind] = []
            validation[kind] = []
            for seed in SEEDS:
                config = LoopConfig(seed, 8, 24, 3, 0.01, 0.0001, TrainingStepConfig(LossConfig(1, 1), 1, True))
                trained = train_from_scratch("bigru", model, batch, config, train, valid)
                trained_by_kind[kind].append((trained, tokenizer, batch))
                validation[kind].append({"seed": seed, "best_epoch": trained.best_epoch,
                                         "metrics": _evaluate(trained.model, [x for x in rows if x.split == "validation"], tokenizer, batch)})
        scores = {kind: statistics.fmean(run["metrics"]["intent_accuracy"] for run in runs)
                  for kind, runs in validation.items()}
        selected = max(("word", "character"), key=lambda kind: (scores[kind], kind == "word"))
        # No test inference occurs before the validation selection above.
        test = [{"seed": trained.seed, "metrics": _evaluate(trained.model, [x for x in rows if x.split == "test"], tokenizer, batch)}
                for trained, tokenizer, batch in trained_by_kind[selected]]
    finally:
        torch.set_num_threads(old_threads)
    canonical = json.dumps([(x.group, x.split, x.text, x.intent, None if x.span is None else (x.span.start, x.span.end, x.span.entity_type))
                            for x in rows], ensure_ascii=False, separators=(",", ":"))
    return {"scope": "synthetic only; no approval or deployment", "dataset_sha256": sha256(canonical.encode()).hexdigest(),
            "split_counts": {split: sum(x.split == split for x in rows) for split in ("train", "validation", "test")},
            "group_counts": {split: sum(s == split for s in group_split.values()) for split in ("train", "validation", "test")},
            "seeds": list(SEEDS), "torch_version": str(torch.__version__), "python_version": platform.python_version(),
            "platform": platform.platform(), "threads": 1, "model": "BiGRU from scratch",
            "configuration": {"embedding": 12, "hidden": 12, "layers": 1, "dropout": 0.1, "epochs_max": 8,
                              "batch_size": 24, "patience": 3, "learning_rate": 0.01, "weight_decay": 0.0001, "clip": 1},
            "selection_rule": "mean validation intent accuracy over five seeds; word wins ties; epoch by validation loss",
            "validation_mean_intent_accuracy": scores, "selected_representation": selected,
            "validation_runs": validation, "test_selected_runs": test,
            "test_mean_intent_accuracy": statistics.fmean(x["metrics"]["intent_accuracy"] for x in test),
            "limitations": ["synthetic templates, small held-out groups, shared entity values across splits",
                            "no human review, threshold calibration, production data, or deployment approval",
                            "invalid BIO counted as no spans and reported separately"]}


def main():
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    result = run_experiment()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")

if __name__ == "__main__":
    main()
