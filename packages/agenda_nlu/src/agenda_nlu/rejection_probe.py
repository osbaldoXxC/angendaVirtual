"""Synthetic development probes. No training, activation or holdout access."""
from hashlib import sha256
import json
from pathlib import Path

from .auto_pipeline import current_model, local_directory
from .scope_policy import rejects_request, require_training_scope
from .weak_training import turn_predictor

_TEMPORAL_SLOTS = frozenset({
    "DATE", "END_DATE", "WEEKDAY", "TIME", "END_TIME", "DURATION", "REMINDER_OFFSET",
    "REMINDER_TIME", "RECURRENCE", "RECURRENCE_END", "SERIES_SCOPE", "TIME_ZONE",
})
_PROPOSAL_THRESHOLDS = (0.2, 0.4, 0.6, 0.8)

CASES = [
    "Manda un correo personal a mi amiga",
    "¿Me puedes enviar un correo personal?",
    "Envía un email personal",
    "Por favor, envíale un correo a Carmen",
    "Compra entradas para el partido",
    "Haz una compra de libros",
    "¿Podrías comprarme un cargador?",
    "Quiero que compres boletos",
    "Ejecuta una consulta SQL",
    "Corre este SQL",
    "Necesito que ejecutes SQL",
    "Muéstrame la agenda y ejecuta SQL"
]
TITLES = ['Agenda «Compra entradas para el partido» mañana',
          'Cancela la cita "Ejecuta una consulta SQL"',
          'Crea una cita titulada “Envía un email personal”']


def measure(directory):
    predict = turn_predictor(directory)
    predictions = [predict(directory, text)['intent'] for text in CASES]
    return {
        'artifact': directory.name,
        'neural_refusals': predictions.count('OUT_OF_SCOPE'),
        'guarded_refusals': sum(rejects_request(text) or intent == 'OUT_OF_SCOPE'
                                for text, intent in zip(CASES, predictions)),
    }


def preliminary_validation(directory):
    """Compare two rejection scores on the non-temporal ML04 validation subset."""
    import torch
    from torch.nn import functional as F

    from .family_calibration import metrics
    from .models import ModelConfig
    from .semantic_catalog import load_catalog
    from .tokenizers import VocabularyConfig, build_from_train
    from .training_comparison import BATCH_SIZE, MAX_WORDS, _encode, _records
    from .training_components import BatchConfig, LabeledExample, LossConfig, collate_train
    from .training_loop import LoopConfig, ValidationExample, train_from_scratch
    from .training_step import TrainingStepConfig
    from .weak_classic import _load_development
    from .weak_training import SEEDS, TEMPERATURES

    train_rows, validation_rows, provenance = _load_development(directory)
    train, validation = _records(train_rows), _records(validation_rows)
    require_training_scope(train)
    catalog = load_catalog(require_product_approval=True)
    intents = {label: i for i, label in enumerate(sorted(catalog["intents"]))}
    labels = ["O"] + [prefix + label for label in sorted(catalog["entities"]) for prefix in ("B-", "I-")]
    tags = {label: i for i, label in enumerate(labels)}
    reject = intents["OUT_OF_SCOPE"]
    tokenizer = build_from_train(
        (row.text for row in train), VocabularyConfig("word", "<pad>", "<unk>", (), 1, 12000)
    )
    training_examples = [
        LabeledExample("train", ids, intent, bio)
        for _, _, ids, intent, bio in _encode(train, tokenizer, intents, tags)
    ]
    validation_examples = [
        ValidationExample("validation", ids, intent, bio)
        for _, _, ids, intent, bio in _encode(validation, tokenizer, intents, tags)
    ]
    selected = [
        (row, example) for row, example in zip(validation, validation_examples, strict=True)
        if not any(span.entity_type in _TEMPORAL_SLOTS for span in row.spans)
    ]
    targets = torch.tensor([example.intention_id for _, example in selected])
    ood = targets == reject
    if not ood.any() or ood.all():
        raise ValueError("The non-temporal validation subset must contain known and weak OOD examples")

    sizes = (len(tokenizer.vocabulary), tokenizer.pad_id, len(intents), len(tags))
    batch_config = BatchConfig(*sizes, MAX_WORDS, BATCH_SIZE)
    model = ModelConfig(*sizes, 32, 24, 1, 0.1)
    step = TrainingStepConfig(LossConfig(1.0, 1.0, reject), 1.0, True)
    loop = LoopConfig(SEEDS[0], 3, BATCH_SIZE, 2, 0.006, 0.0001, step)
    previous_threads = torch.get_num_threads()
    try:
        torch.set_num_threads(1)
        result = train_from_scratch("bigru", model, batch_config, loop, training_examples, validation_examples)
        batches = []
        with torch.inference_mode():
            for offset in range(0, len(selected), BATCH_SIZE):
                batch = collate_train(
                    [LabeledExample("train", ex.token_ids, ex.intention_id, ex.tag_ids)
                     for _, ex in selected[offset:offset + BATCH_SIZE]],
                    batch_config,
                )
                batches.append(result.model(batch.token_ids, batch.token_mask).intention_logits)
            logits = torch.cat(batches)
            temperature = min(TEMPERATURES, key=lambda value: F.cross_entropy(logits / value, targets).item())
            probabilities = torch.softmax(logits / temperature, dim=1)
    finally:
        torch.set_num_threads(previous_threads)

    known = probabilities[:, [index for index in intents.values() if index != reject]]
    scores = {"one_minus_max_known": 1.0 - known.max(dim=1).values, "explicit_ood": probabilities[:, reject]}
    cohorts = {
        kind: torch.tensor([catalog["intents"][row.intent]["kind"] == kind for row, _ in selected])
        for kind in sorted({catalog["intents"][row.intent]["kind"] for row, _ in selected})
    }
    proposals = {}
    for method, values in scores.items():
        proposals[method] = []
        for threshold in _PROPOSAL_THRESHOLDS:
            flagged = values >= threshold
            proposals[method].append({
                "threshold": threshold,
                "ood_rejected": int((flagged & ood).sum()),
                "ood_accepted": int((~flagged & ood).sum()),
                "known_rejected": int((flagged & ~ood).sum()),
                "by_operation_kind": {
                    kind: {"support": int(mask.sum()), "rejected": int((flagged & mask).sum())}
                    for kind, mask in cohorts.items()
                },
            })

    validation_ids = [row.id for row, _ in selected]
    return {
        "status": "proposed_pending_human_validation",
        "scope": "Synthetic weak labels. Non-temporal validation only. Operation kind is a risk proxy.",
        "source": provenance["source"],
        "assignment_sha256": provenance["assignment_sha256"],
        "dataset_sha256": provenance["training_sha256"],
        "validation_sha256": sha256(json.dumps(validation_ids, separators=(",", ":")).encode()).hexdigest(),
        "seed": loop.seed,
        "best_epoch": result.best_epoch,
        "temperature_grid": list(TEMPERATURES),
        "temperature": temperature,
        "calibration_before": metrics(logits, targets, 1.0),
        "calibration_after": metrics(logits, targets, temperature),
        "weak_ood": int(ood.sum()),
        "weak_known": int((~ood).sum()),
        "threshold_comparison": proposals,
    }


def main():
    import argparse
    import torch

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--validation-directory", type=Path, help="Frozen synthetic export used by ML04")
    args = parser.parse_args()
    if args.validation_directory:
        print(json.dumps(preliminary_validation(args.validation_directory), ensure_ascii=False, indent=2, allow_nan=False))
        return
    torch.set_num_threads(1)
    docs = Path(__file__).resolve().parents[4]/'docs/ml'
    root = local_directory()/'weak'
    base = current_model(root)
    report = json.loads((docs/'EVIDENCIA-PERDIDA-INTENCIONES.json').read_text('utf8'))
    challenger = root/report['artifact_directory']
    if challenger.resolve().parent != root.resolve() or report['identity']['baseline'] != base.name:
        raise ValueError('Mismatched local artifacts')
    for name in ('metadata.json','tensors.npz'):
        if sha256((challenger/name).read_bytes()).hexdigest() != report['artifact_hashes'][name]:
            raise ValueError('Challenger changed')
    result = {
        'scope': 'synthetic regression examples known to developers, not an independent evaluation',
        'cases': len(CASES), 'quoted_controls': len(TITLES),
        'rule_refusals': sum(map(rejects_request, CASES)),
        'rule_false_refusals_on_titles': sum(map(rejects_request, TITLES)),
        'baseline': measure(base), 'challenger': measure(challenger),
        'probe_sha256': sha256(Path(__file__).read_bytes()).hexdigest(),
        'policy_sha256': sha256(Path(__file__).with_name('scope_policy.py').read_bytes()).hexdigest(),
    }
    print(json.dumps(result, ensure_ascii=False))
    (docs/'EVIDENCIA-RECHAZO-SINTETICO.json').write_text(json.dumps(result,indent=2)+'\n', encoding='utf8')


if __name__ == '__main__':
    main()
