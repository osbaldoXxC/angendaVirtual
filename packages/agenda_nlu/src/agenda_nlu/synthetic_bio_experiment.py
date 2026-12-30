"""Synthetic BIO decoding comparison; no pilot, pretrained weights or model files.

The test split is evaluated only after validation chooses the decoding rule.
Constrained decoding is a sequence search, not a post-processing repair.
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
INTENTS = {"crear": 0, "consultar": 1, "cancelar": 2}
TAGS = {"O": 0, "B-EVENT": 1, "I-EVENT": 2, "B-PERSON": 3, "I-PERSON": 4}
ENTITIES = ("EVENT", "PERSON")
TEMPLATES = {
    "crear": ("organiza {v} ahora", "organizar {v} pronto", "organizacion de {v}", "organizamos {v} hoy", "organizando {v} luego"),
    "consultar": ("examina {v} ahora", "examinar {v} pronto", "examen de {v}", "examinamos {v} hoy", "examinando {v} luego"),
    "cancelar": ("interrumpe {v} ahora", "interrumpir {v} pronto", "interrupcion de {v}", "interrumpimos {v} hoy", "interrumpiendo {v} luego"),
}
VALUES = {"train": (("EVENT", "inspeccion tecnica"), ("EVENT", "jornada contable"),
                    ("PERSON", "jose bravo"), ("PERSON", "rita campos"), (None, "")),
          "validation": (("EVENT", "sesion medica"), ("EVENT", "reunion financiera"),
                         ("PERSON", "maria salazar"), ("PERSON", "ana ramirez"), (None, "")),
          "test": (("EVENT", "taller musical"), ("EVENT", "audiencia civil"),
                   ("PERSON", "pablo zurita"), ("PERSON", "sofia lara"), (None, ""))}

@dataclass(frozen=True)
class Example:
    group: str
    split: str
    text: str
    intent: str
    span: EntitySpan | None


def make_examples():
    result = []
    for intent, templates in TEMPLATES.items():
        for i, template in enumerate(templates):
            split = "train" if i < 3 else "validation" if i == 3 else "test"
            for entity, value in VALUES[split]:
                text = " ".join(template.format(v=value).split())
                start = text.index(value) if value else 0
                span = EntitySpan(start, start + len(value), entity) if entity else None
                result.append(Example(f"{intent}-{i}", split, text, intent, span))
    return tuple(result)


def constrained_bio(logits):
    """Viterbi maximum-logit path in the explicit BIO grammar; stable tie order."""
    if logits.ndim != 2 or logits.shape[0] < 1 or logits.shape[1] != len(TAGS) or not torch.isfinite(logits).all().item():
        raise ValueError("Finite BIO logits of shape [tokens, tags] required")
    # I-X only follows B-X or I-X; O and B-X are always legal.
    predecessors = ((0, 1, 2, 3, 4), (0, 1, 2, 3, 4), (1, 2), (0, 1, 2, 3, 4), (3, 4))
    scores = [float(logits[0, label]) if label in (0, 1, 3) else float("-inf") for label in range(5)]
    paths = [[label] for label in range(5)]
    for position in range(1, logits.shape[0]):
        next_scores, next_paths = [], []
        for label in range(5):
            best = max(predecessors[label], key=lambda prev: (scores[prev], -prev))
            next_scores.append(scores[best] + float(logits[position, label]))
            next_paths.append(paths[best] + [label])
        scores, paths = next_scores, next_paths
    return paths[max(range(5), key=lambda label: (scores[label], -label))]


def _encode(row, tokenizer):
    tokens = tokenizer.encode(row.text)
    labels = spans_to_bio_ids(row.text, tokens, (row.span,) if row.span else (), TAGS)
    return tuple(token.token_id for token in tokens), labels


def _evaluate(model, tokenizer, batch_config, rows, constrained):
    counts = {x: {"support": 0, "predicted": 0, "true_positive": 0} for x in ENTITIES}
    intents = {x: {"support": 0, "correct": 0} for x in INTENTS}
    invalid = 0
    for row in rows:
        tokens = tokenizer.encode(row.text)
        ids, expected = _encode(row, tokenizer)
        batch = collate_train([LabeledExample("train", ids, INTENTS[row.intent], expected)], batch_config)
        with torch.inference_mode():
            out = model(batch.token_ids, batch.token_mask)
        intents[row.intent]["support"] += 1
        intents[row.intent]["correct"] += int(out.intention_logits.argmax(-1).item() == INTENTS[row.intent])
        if row.span:
            counts[row.span.entity_type]["support"] += 1
        logits = out.tag_logits[0]
        predicted = constrained_bio(logits) if constrained else logits.argmax(-1).tolist()
        try:
            spans = bio_ids_to_spans(row.text, tokens, predicted, TAGS)
        except ValueError:
            invalid += 1
            continue
        for span in spans:
            counts[span.entity_type]["predicted"] += 1
            counts[span.entity_type]["true_positive"] += int(span == row.span)
    for item in counts.values():
        den = item["support"] + item["predicted"]
        item["exact_f1"] = 2 * item["true_positive"] / den if den else None
    for item in intents.values():
        item["accuracy"] = item["correct"] / item["support"] if item["support"] else None
    support = sum(x["support"] for x in counts.values())
    pred = sum(x["predicted"] for x in counts.values())
    tp = sum(x["true_positive"] for x in counts.values())
    return {"examples": len(rows), "invalid_bio_sequences": invalid, "entity_exact_f1": 2 * tp / (support + pred),
            "intent_accuracy": sum(x["correct"] for x in intents.values()) / len(rows),
            "by_entity": counts, "by_intent": intents}


def run_experiment():
    """Select greedy or constrained by mean validation exact entity F1 only."""
    rows = make_examples()
    groups = {}
    for row in rows:
        if row.group in groups and groups[row.group] != row.split:
            raise ValueError("Group crosses splits")
        groups[row.group] = row.split
    if len({row.text for row in rows}) != len(rows):
        raise ValueError("Duplicate texts")
    for a, b in (("train", "validation"), ("train", "test"), ("validation", "test")):
        if {x[1] for x in VALUES[a] if x[1]} & {x[1] for x in VALUES[b] if x[1]}:
            raise ValueError("Entity values overlap")
    tokenizer = build_from_train((x.text for x in rows if x.split == "train"),
                                 VocabularyConfig("word", "<pad>", "<unk>", (), 1, 128))
    batch = BatchConfig(len(tokenizer.vocabulary), 0, len(INTENTS), len(TAGS), 32, 15)
    model = ModelConfig(len(tokenizer.vocabulary), 0, len(INTENTS), len(TAGS), 12, 12, 1, 0.1)
    train, valid = [], []
    for row in rows:
        if row.split == "test":
            continue
        ids, tags = _encode(row, tokenizer)
        if row.split == "train":
            train.append(LabeledExample("train", ids, INTENTS[row.intent], tags))
        else:
            valid.append(ValidationExample("validation", ids, INTENTS[row.intent], tags))
    trained, validation = [], {"greedy": [], "constrained": []}
    previous_threads = torch.get_num_threads()
    try:
        torch.set_num_threads(1)
        for seed in SEEDS:
            config = LoopConfig(seed, 10, 15, 3, 0.01, 0.0001, TrainingStepConfig(LossConfig(1, 1), 1, True))
            result = train_from_scratch("bigru", model, batch, config, train, valid)
            trained.append(result)
            for name in validation:
                val = _evaluate(result.model, tokenizer, batch, [x for x in rows if x.split == "validation"], name == "constrained")
                validation[name].append({"seed": seed, "best_epoch": result.best_epoch, "metrics": val})
        scores = {name: statistics.fmean(x["metrics"]["entity_exact_f1"] for x in runs) for name, runs in validation.items()}
        selected = max(("greedy", "constrained"), key=lambda name: (scores[name], name == "greedy"))
        # Test is never scored before this validation-only decision.
        test = [{"seed": result.seed, "metrics": _evaluate(result.model, tokenizer, batch,
                 [x for x in rows if x.split == "test"], selected == "constrained")} for result in trained]
    finally:
        torch.set_num_threads(previous_threads)
    canonical = json.dumps([(x.group, x.split, x.text, x.intent, None if not x.span else (x.span.start, x.span.end, x.span.entity_type)) for x in rows], ensure_ascii=False, separators=(",", ":"))
    return {"scope": "synthetic only; not approved or deployable", "dataset_sha256": sha256(canonical.encode()).hexdigest(),
            "split_counts": {s: sum(x.split == s for x in rows) for s in VALUES},
            "group_counts": {s: sum(value == s for value in groups.values()) for s in VALUES},
            "seeds": list(SEEDS), "torch_version": str(torch.__version__), "python_version": platform.python_version(),
            "platform": platform.platform(), "threads": 1, "tokenizer": "word; trained only on train",
            "configuration": {"architecture": "BiGRU", "embedding": 12, "hidden": 12, "layers": 1, "dropout": 0.1,
                              "epochs_max": 10, "patience": 3, "batch_size": 15, "learning_rate": 0.01,
                              "weight_decay": 0.0001, "gradient_clip": 1.0},
            "selection_rule": "mean validation exact entity F1; greedy wins ties; epoch by validation loss",
            "validation_mean_entity_f1": scores, "selected_decoder": selected, "validation_runs": validation,
            "test_selected_runs": test,
            "test_mean_entity_f1": statistics.fmean(x["metrics"]["entity_exact_f1"] for x in test),
            "test_mean_intent_accuracy": statistics.fmean(x["metrics"]["intent_accuracy"] for x in test),
            "limitations": ["synthetic small dataset; entity names and templates disjoint across splits",
                            "unknown tokens and shared generic context remain; no clinical or operational claims",
                            "invalid BIO is counted as no spans and separately reported",
                            "constrained decoder is experimental and does not alter runtime"]}


def main():
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    report = run_experiment()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")

if __name__ == "__main__":
    main()
