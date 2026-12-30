"""Larger deterministic synthetic word-level multitask NLU experiment.

Pure generators are reusable, never read pilot data, and never persist weights.
The held-out test is evaluated after epoch selection using validation loss only.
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
INTENTS = {name: index for index, name in enumerate(("CREATE_EVENT", "QUERY_EVENTS", "CANCEL_EVENT", "UPDATE_EVENT", "RESCHEDULE_EVENT", "ASSIGN_EVENT"))}
ENTITY_TYPES = ("PERSON", "LOCATION", "DATE", "TIME")
TAGS = {name: index for index, name in enumerate(("O", *(f"{prefix}-{entity}" for entity in ENTITY_TYPES for prefix in ("B", "I"))))}
# Each entry is a distinct template family; the last two are held out.
FAMILIES = {
    "CREATE_EVENT": ("crea una cita {slot} ahora", "agenda una cita {slot} por favor", "registra una llamada {slot} para mi", "agrega una cita {slot} al calendario", "{slot} crea una cita nueva", "con este dato {slot} agenda la cita"),
    "QUERY_EVENTS": ("consulta las citas {slot} ahora", "muestra las citas {slot} por favor", "busca una cita {slot} para mi", "lista las citas {slot} del calendario", "{slot} consulta las llamadas actuales", "con este dato {slot} busca las llamadas"),
    "CANCEL_EVENT": ("cancela la cita {slot} ahora", "anula una cita {slot} por favor", "cancela la reunion {slot} para mi", "suspende la cita {slot} del calendario", "{slot} cancela la cita indicada", "con este dato {slot} anula la cita"),
    "UPDATE_EVENT": ("actualiza la cita {slot} ahora", "edita una cita {slot} por favor", "actualiza la reunion {slot} para mi", "modifica la cita {slot} del calendario", "{slot} actualiza la cita indicada", "con este dato {slot} edita la cita"),
    "RESCHEDULE_EVENT": ("reprograma la cita {slot} ahora", "mueve una cita {slot} por favor", "reprograma la reunion {slot} para mi", "traslada la cita {slot} del calendario", "{slot} reprograma la cita indicada", "con este dato {slot} mueve la cita"),
    "ASSIGN_EVENT": ("asigna la cita {slot} ahora", "asigna una cita {slot} por favor", "asigna la reunion {slot} para mi", "asigna la cita {slot} del calendario", "{slot} asigna la cita indicada", "con este dato {slot} asigna la cita"),
}
VALUES = {
    "train": {
        "PERSON": ("ana lopez", "luis perez", "marta rios", "jose flores", "elena cruz", "pablo soto", "laura mora", "diego ruiz"),
        "LOCATION": ("sala norte", "oficina central", "edificio alfa", "despacho azul", "plaza sur", "centro oeste", "salon rojo", "torre uno"),
        "DATE": ("lunes ocho", "martes nueve", "miercoles diez", "jueves once", "viernes doce", "sabado trece", "domingo catorce", "lunes quince"),
        "TIME": ("ocho treinta", "nueve quince", "diez cuarenta", "once veinte", "doce treinta", "una quince", "dos cuarenta", "tres veinte"),
    },
    "validation": {
        "PERSON": ("rosa pineda", "enrique diaz", "carmen nieves", "roberto luna", "ines fuentes", "felipe reyes", "violeta campos", "omar rivera"),
        "LOCATION": ("sala valle", "oficina lago", "edificio beta", "despacho verde", "plaza este", "centro rio", "salon blanco", "torre dos"),
        "DATE": ("martes dieciseis", "miercoles diecisiete", "jueves dieciocho", "viernes diecinueve", "sabado veinte", "domingo veintiuno", "lunes veintidos", "martes veintitres"),
        "TIME": ("cuatro treinta", "cinco quince", "seis cuarenta", "siete veinte", "ocho diez", "nueve cinco", "diez doce", "once trece"),
    },
    "test": {
        "PERSON": ("iris cordova", "tomas avila", "norma santos", "arturo cordero", "claudia moya", "raul acosta", "celia niebla", "ivan rios"),
        "LOCATION": ("sala olivo", "oficina mar", "edificio delta", "despacho naranja", "plaza sol", "centro sierra", "salon gris", "torre cuatro"),
        "DATE": ("enero cuatro", "febrero seis", "marzo siete", "abril ocho", "mayo nueve", "junio diez", "julio once", "agosto doce"),
        "TIME": ("ocho veintiuno", "nueve veintidos", "diez veintitres", "once veinticuatro", "doce veinticinco", "una veintiseis", "dos veintisiete", "tres veintiocho"),
    },
}
SLOT_PREFIX = {"PERSON": "con", "LOCATION": "en", "DATE": "para el dia", "TIME": "a las"}

@dataclass(frozen=True)
class SyntheticExample:
    family: str
    split: str
    text: str
    intent: str
    entity: EntitySpan | None
    value: str | None


def make_examples() -> tuple[SyntheticExample, ...]:
    """Generate labeled synthetic examples with explicit entity contexts."""
    rows = []
    for intent, templates in FAMILIES.items():
        for index, template in enumerate(templates):
            split = "train" if index < 4 else "validation" if index == 4 else "test"
            family = f"{intent}:{index}"
            for kind in ENTITY_TYPES:
                for value in VALUES[split][kind]:
                    text = " ".join(template.format(slot=f"{SLOT_PREFIX[kind]} {value}").split())
                    start = text.index(value)
                    rows.append(SyntheticExample(family, split, text, intent, EntitySpan(start, start + len(value), kind), value))
            text = " ".join(template.format(slot="").split())
            rows.append(SyntheticExample(family, split, text, intent, None, None))
    return tuple(rows)


def validate_partitions(rows):
    groups = {s: set() for s in VALUES}
    values = {s: set() for s in VALUES}
    texts = {s: set() for s in VALUES}
    for row in rows:
        groups[row.split].add(row.family)
        texts[row.split].add(row.text)
        if row.value is not None:
            values[row.split].add(row.value)
    for left, right in (("train", "validation"), ("train", "test"), ("validation", "test")):
        if groups[left] & groups[right] or values[left] & values[right] or texts[left] & texts[right]:
            raise ValueError("Split leakage in family, complete entity value or text")
    if len(rows) != sum(len(item) for item in texts.values()):
        raise ValueError("Duplicate text")
    return groups


def _encode(row, tokenizer):
    tokens = tokenizer.encode(row.text)
    labels = spans_to_bio_ids(row.text, tokens, (row.entity,) if row.entity else (), TAGS)
    return tuple(token.token_id for token in tokens), labels


def evaluate(model, tokenizer, batch_config, rows):
    """Compute per-intent accuracy and exact span F1; report invalid BIO."""
    intents = {name: {"support": 0, "correct": 0} for name in INTENTS}
    entities = {name: {"support": 0, "predicted": 0, "true_positive": 0} for name in ENTITY_TYPES}
    invalid = 0
    for row in rows:
        tokens = tokenizer.encode(row.text)
        ids, labels = _encode(row, tokenizer)
        batch = collate_train([LabeledExample("train", ids, INTENTS[row.intent], labels)], batch_config)
        with torch.inference_mode():
            result = model(batch.token_ids, batch.token_mask)
        intents[row.intent]["support"] += 1
        intents[row.intent]["correct"] += int(result.intention_logits.argmax(-1).item() == INTENTS[row.intent])
        if row.entity:
            entities[row.entity.entity_type]["support"] += 1
        try:
            spans = bio_ids_to_spans(row.text, tokens, result.tag_logits[0].argmax(-1).tolist(), TAGS)
        except ValueError:
            invalid += 1
            continue
        for span in spans:
            entities[span.entity_type]["predicted"] += 1
            entities[span.entity_type]["true_positive"] += int(span == row.entity)
    for item in intents.values():
        item["accuracy"] = item["correct"] / item["support"] if item["support"] else None
    for item in entities.values():
        denominator = item["support"] + item["predicted"]
        item["exact_f1"] = 2 * item["true_positive"] / denominator if denominator else None
    support = sum(x["support"] for x in entities.values())
    predicted = sum(x["predicted"] for x in entities.values())
    true_positive = sum(x["true_positive"] for x in entities.values())
    return {"examples": len(rows), "intent_accuracy": sum(x["correct"] for x in intents.values()) / len(rows),
            "entity_exact_f1": 2 * true_positive / (support + predicted), "invalid_bio_sequences": invalid,
            "by_intent": intents, "by_entity": entities}


def run_experiment():
    rows = make_examples()
    groups = validate_partitions(rows)
    tokenizer = build_from_train((x.text for x in rows if x.split == "train"),
                                 VocabularyConfig("word", "<pad>", "<unk>", (), 1, 512))
    batch = BatchConfig(len(tokenizer.vocabulary), 0, len(INTENTS), len(TAGS), 32, 32)
    model_config = ModelConfig(len(tokenizer.vocabulary), 0, len(INTENTS), len(TAGS), 16, 16, 1, 0.1)
    train, valid = [], []
    for row in rows:
        if row.split == "test":
            continue
        ids, tags = _encode(row, tokenizer)
        if row.split == "train":
            train.append(LabeledExample("train", ids, INTENTS[row.intent], tags))
        else:
            valid.append(ValidationExample("validation", ids, INTENTS[row.intent], tags))
    old_threads = torch.get_num_threads()
    results = []
    try:
        torch.set_num_threads(1)
        for seed in SEEDS:
            config = LoopConfig(seed, 12, 32, 4, 0.008, 0.0001, TrainingStepConfig(LossConfig(1, 1), 1, True))
            trained = train_from_scratch("bigru", model_config, batch, config, train, valid)
            val_metrics = evaluate(trained.model, tokenizer, batch, [x for x in rows if x.split == "validation"])
            test_metrics = evaluate(trained.model, tokenizer, batch, [x for x in rows if x.split == "test"])
            results.append({"seed": seed, "epochs": len(trained.history), "best_epoch": trained.best_epoch,
                            "best_validation_loss": trained.history[trained.best_epoch - 1].validation_loss,
                            "validation": val_metrics, "test": test_metrics})
    finally:
        torch.set_num_threads(old_threads)
    summaries = {split: {metric: {"mean": statistics.fmean(r[split][metric] for r in results),
                                  "population_std": statistics.pstdev(r[split][metric] for r in results),
                                  "min": min(r[split][metric] for r in results),
                                  "max": max(r[split][metric] for r in results)}
                         for metric in ("intent_accuracy", "entity_exact_f1")}
                 for split in ("validation", "test")}
    canonical = json.dumps([(x.family, x.split, x.text, x.intent,
                             None if x.entity is None else (x.entity.start, x.entity.end, x.entity.entity_type)) for x in rows],
                           ensure_ascii=False, separators=(",", ":"))
    return {"scope": "synthetic only; not approved or deployable", "dataset_sha256": sha256(canonical.encode()).hexdigest(),
            "split_counts": {split: sum(x.split == split for x in rows) for split in VALUES},
            "group_counts": {split: len(group) for split, group in groups.items()},
            "seeds": list(SEEDS), "torch_version": str(torch.__version__), "python_version": platform.python_version(),
            "platform": platform.platform(), "threads": 1, "vocabulary_size": len(tokenizer.vocabulary),
            "tokenizer": "word fitted on train only", "decoder": "greedy BIO; invalid sequences rejected",
            "configuration": {"architecture": "BiGRU", "embedding": 16, "hidden": 16, "layers": 1, "dropout": 0.1,
                              "epochs_max": 12, "patience": 4, "batch_size": 32, "learning_rate": 0.008,
                              "weight_decay": 0.0001, "gradient_clip": 1.0, "loss": "intent CE + token BIO CE"},
            "selection": "best validation loss per seed; no test-based tuning",
            "runs": results, "aggregate": summaries,
            "protocol_note": 'A preliminary synthetic run lacked requested call contexts; after viewing its test results, call contexts were added and all test families and complete entity values were replaced before this final run. No hyperparameters were adjusted. Validation families partly overlap the preliminary run; treat this as exploratory, not pristine final evidence.',
            "limitations": ["synthetic templates and values; no human-reviewed or real corpus",
                            "complete entity values and families disjoint, but individual words and context may recur",
                            "one explicit entity at most per example; no negation, ambiguity or multi-instruction evaluation",
                            "invalid BIO counts as no predicted span and is separately reported",
                            "no production quality, safety, calibration or deployment conclusion"]}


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
