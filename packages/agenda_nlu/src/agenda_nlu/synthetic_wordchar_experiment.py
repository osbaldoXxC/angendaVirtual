"""Isolated synthetic word/character experiment; no pilot or production actions.

The NPZ artifact contains numeric tensors only, loaded with allow_pickle=False.
JSON metadata is untrusted input: validate it and never execute it. This module
is experimental and its predictions are not authorized or production-ready.
"""
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
import json
import os
import platform
import statistics
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F
from torch.nn.utils.rnn import pack_padded_sequence, pad_packed_sequence

from .bio_alignment import EntitySpan, bio_ids_to_spans, spans_to_bio_ids
from .synthetic_context_experiment import VALUES, INTENTS, ENTITY_TYPES, TAGS
from .tokenizers import FrozenTokenizer, VocabularyConfig, build_from_train

SEEDS = (101, 202, 303, 404, 505)
# New template families, distinct from previous experiments, with four entities.
TEMPLATES = {
 "CREATE_EVENT": ("crea una cita con {p} en {l} para el dia {d} a las {t}", "agenda con {p} en {l} para el dia {d} a las {t} una cita", "registra una cita para el dia {d} con {p} en {l} a las {t}", "con {p} crea una cita en {l} para el dia {d} a las {t}", "a las {t} agenda una cita con {p} en {l} para el dia {d}"),
 "QUERY_EVENTS": ("consulta la cita con {p} en {l} para el dia {d} a las {t}", "busca con {p} en {l} para el dia {d} a las {t} la cita", "muestra la cita para el dia {d} con {p} en {l} a las {t}", "con {p} consulta la cita en {l} para el dia {d} a las {t}", "a las {t} busca la cita con {p} en {l} para el dia {d}"),
 "CANCEL_EVENT": ("cancela la cita con {p} en {l} para el dia {d} a las {t}", "anula con {p} en {l} para el dia {d} a las {t} la cita", "suspende la cita para el dia {d} con {p} en {l} a las {t}", "con {p} cancela la cita en {l} para el dia {d} a las {t}", "a las {t} anula la cita con {p} en {l} para el dia {d}"),
 "UPDATE_EVENT": ("actualiza la cita con {p} en {l} para el dia {d} a las {t}", "edita con {p} en {l} para el dia {d} a las {t} la cita", "modifica la cita para el dia {d} con {p} en {l} a las {t}", "con {p} actualiza la cita en {l} para el dia {d} a las {t}", "a las {t} edita la cita con {p} en {l} para el dia {d}"),
 "RESCHEDULE_EVENT": ("reprograma la cita con {p} en {l} para el dia {d} a las {t}", "mueve con {p} en {l} para el dia {d} a las {t} la cita", "traslada la cita para el dia {d} con {p} en {l} a las {t}", "con {p} reprograma la cita en {l} para el dia {d} a las {t}", "a las {t} mueve la cita con {p} en {l} para el dia {d}"),
 "ASSIGN_EVENT": ("asigna la cita con {p} en {l} para el dia {d} a las {t}", "asigna con {p} en {l} para el dia {d} a las {t} la cita", "asigna la cita para el dia {d} con {p} en {l} a las {t}", "con {p} asigna la cita en {l} para el dia {d} a las {t}", "a las {t} asigna la cita con {p} en {l} para el dia {d}"),
}

@dataclass(frozen=True)
class Row:
    group: str
    split: str
    text: str
    intent: str
    spans: tuple[EntitySpan, ...]


def examples():
    """Generate separate families and entity values with four spans per phrase."""
    rows = []
    keys = (("p", "PERSON"), ("l", "LOCATION"), ("d", "DATE"), ("t", "TIME"))
    for intent, families in TEMPLATES.items():
        for index, template in enumerate(families):
            split = "train" if index < 3 else "validation" if index == 3 else "test"
            for n in range(32):
                source = VALUES[split]
                args = {"p": source["PERSON"][n % 8], "l": source["LOCATION"][(n // 8) % 8],
                        "d": source["DATE"][(n * 3 + n // 8) % 8], "t": source["TIME"][(n * 5 + n // 8) % 8]}
                text = template.format(**args)
                spans = tuple(sorted((EntitySpan(text.index(args[key]), text.index(args[key]) + len(args[key]), label)
                                      for key, label in keys), key=lambda x: x.start))
                rows.append(Row(f"{intent}:{index}", split, text, intent, spans))
    return tuple(rows)


def prepare(rows):
    groups = {s: set() for s in VALUES}
    texts = {s: set() for s in VALUES}
    for row in rows:
        groups[row.split].add(row.group); texts[row.split].add(row.text)
    for a, b in (("train", "validation"), ("train", "test"), ("validation", "test")):
        if groups[a] & groups[b] or texts[a] & texts[b] or any(set(VALUES[a][e]) & set(VALUES[b][e]) for e in ENTITY_TYPES):
            raise ValueError("Split leakage")
    if sum(map(len, texts.values())) != len(rows):
        raise ValueError("Duplicate synthetic text")
    tokenizer = build_from_train((x.text for x in rows if x.split == "train"),
                                 VocabularyConfig("word", "<pad>", "<unk>", (), 1, 512))
    characters = tuple(sorted({ch for x in rows if x.split == "train" for ch in x.text if not ch.isspace()}))
    return tokenizer, characters, groups


class WordCharacterBiGRU(nn.Module):
    def __init__(self, vocab_size, char_count):
        super().__init__()
        self.words = nn.Embedding(vocab_size, 20, padding_idx=0)
        self.chars = nn.Embedding(char_count + 2, 12, padding_idx=0)
        self.encoder = nn.GRU(32, 24, batch_first=True, bidirectional=True)
        self.intent = nn.Linear(48, len(INTENTS))
        self.bio = nn.Linear(48, len(TAGS))

    def forward(self, words, chars, mask, word_dropout=0.0):
        if self.training and word_dropout:
            dropped = (torch.rand(words.shape, device=words.device) < word_dropout) & mask
            words = words.masked_fill(dropped, 1)
        char_mask = (chars != 0).unsqueeze(-1)
        chars = (self.chars(chars) * char_mask).sum(2) / char_mask.sum(2).clamp(min=1)
        inputs = torch.cat((self.words(words), chars), dim=-1)
        packed = pack_padded_sequence(inputs, mask.sum(1).cpu(), batch_first=True, enforce_sorted=False)
        encoded, _ = self.encoder(packed)
        encoded, _ = pad_packed_sequence(encoded, batch_first=True, total_length=words.shape[1])
        pooled = (encoded * mask.unsqueeze(-1)).sum(1) / mask.sum(1).unsqueeze(-1)
        return self.intent(pooled), self.bio(encoded)


def batch_for(rows, tokenizer, characters):
    char_ids = {c: i + 2 for i, c in enumerate(characters)}
    encoded = [(tokenizer.encode(x.text), x) for x in rows]
    width = max(len(tokens) for tokens, _ in encoded)
    max_chars = max(len(token.text) for tokens, _ in encoded for token in tokens)
    words = torch.zeros((len(rows), width), dtype=torch.long)
    chars = torch.zeros((len(rows), width, max_chars), dtype=torch.long)
    mask = torch.zeros((len(rows), width), dtype=torch.bool)
    tags = torch.full((len(rows), width), -100, dtype=torch.long)
    for i, (tokens, row) in enumerate(encoded):
        words[i, :len(tokens)] = torch.tensor([t.token_id for t in tokens])
        mask[i, :len(tokens)] = True
        tags[i, :len(tokens)] = torch.tensor(spans_to_bio_ids(row.text, tokens, row.spans, TAGS))
        for j, token in enumerate(tokens):
            chars[i, j, :len(token.text)] = torch.tensor([char_ids.get(c, 1) for c in token.text])
    return words, chars, mask, torch.tensor([INTENTS[x.intent] for x in rows]), tags


def decode(logits):
    """Viterbi constrained to legal BIO transitions with stable tie-breaking."""
    if logits.ndim != 2 or not len(logits) or logits.shape[1] != len(TAGS) or not torch.isfinite(logits).all().item():
        raise ValueError("Invalid logits")
    labels = list(TAGS)
    allowed = [tuple(i for i, prior in enumerate(labels) if not label.startswith("I-") or prior in ("B-" + label[2:], label)) for label in labels]
    scores = [float(logits[0, i]) if not label.startswith("I-") else float("-inf") for i, label in enumerate(labels)]
    paths = [[i] for i in range(len(labels))]
    for row in logits[1:]:
        next_scores, next_paths = [], []
        for i, previous in enumerate(allowed):
            best = max(previous, key=lambda j: (scores[j], -j))
            next_scores.append(scores[best] + float(row[i])); next_paths.append(paths[best] + [i])
        scores, paths = next_scores, next_paths
    return paths[max(range(len(labels)), key=lambda j: (scores[j], -j))]


def evaluate(model, rows, tokenizer, characters):
    model.eval()
    intents = {k: {"support": 0, "correct": 0} for k in INTENTS}
    entities = {k: {"support": 0, "predicted": 0, "true_positive": 0} for k in ENTITY_TYPES}
    logits_all, expected_all, invalid = [], [], 0
    with torch.inference_mode():
        for start in range(0, len(rows), 32):
            part = rows[start:start + 32]
            words, chars, mask, expected, _ = batch_for(part, tokenizer, characters)
            ilogits, tlogits = model(words, chars, mask)
            logits_all.append(ilogits); expected_all.append(expected)
            for i, row in enumerate(part):
                intents[row.intent]["support"] += 1
                intents[row.intent]["correct"] += int(ilogits[i].argmax().item() == INTENTS[row.intent])
                for span in row.spans:
                    entities[span.entity_type]["support"] += 1
                try:
                    predicted = bio_ids_to_spans(row.text, tokenizer.encode(row.text), decode(tlogits[i, :int(mask[i].sum())]), TAGS)
                except ValueError:
                    invalid += 1; continue
                for span in predicted:
                    entities[span.entity_type]["predicted"] += 1
                    entities[span.entity_type]["true_positive"] += int(span in row.spans)
    for e in entities.values():
        denom = e["support"] + e["predicted"]
        e["f1"] = 2 * e["true_positive"] / denom if denom else None
    for item in intents.values():
        item["accuracy"] = item["correct"] / item["support"] if item["support"] else None
    tp = sum(e["true_positive"] for e in entities.values())
    denominator = sum(e["support"] + e["predicted"] for e in entities.values())
    return {"examples": len(rows), "intent_accuracy": sum(x["correct"] for x in intents.values()) / len(rows),
            "entity_exact_f1": 2 * tp / denominator, "invalid_bio_sequences": invalid,
            "by_intent": intents, "by_entity": entities}, torch.cat(logits_all), torch.cat(expected_all)


def train(seed, train_rows, val_rows, tokenizer, characters):
    torch.random.default_generator.manual_seed(seed)
    model = WordCharacterBiGRU(len(tokenizer.vocabulary), len(characters))
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.006, weight_decay=0.0001)
    generator = torch.Generator().manual_seed(seed)
    best_loss, best_state, best_epoch, stale = float('inf'), None, 0, 0
    for epoch in range(1, 13):
        model.train()
        order = torch.randperm(len(train_rows), generator=generator).tolist()
        for start in range(0, len(order), 32):
            rows = [train_rows[i] for i in order[start:start+32]]
            words, chars, mask, intent, tags = batch_for(rows, tokenizer, characters)
            optimizer.zero_grad(set_to_none=True)
            ilogits, tlogits = model(words, chars, mask, word_dropout=0.20)
            loss = F.cross_entropy(ilogits, intent) + F.cross_entropy(tlogits.reshape(-1, len(TAGS)), tags.reshape(-1), ignore_index=-100)
            if not torch.isfinite(loss).item():
                raise ValueError("Non-finite loss")
            loss.backward(); nn.utils.clip_grad_norm_(model.parameters(), 1.0, error_if_nonfinite=True); optimizer.step()
        model.eval(); total, count = 0.0, 0
        with torch.inference_mode():
            for start in range(0, len(val_rows), 32):
                part = val_rows[start:start+32]
                w, c, m, i, t = batch_for(part, tokenizer, characters)
                il, tl = model(w, c, m)
                loss = F.cross_entropy(il, i) + F.cross_entropy(tl.reshape(-1, len(TAGS)), t.reshape(-1), ignore_index=-100)
                total += float(loss) * len(part); count += len(part)
        val_loss = total / count
        if val_loss < best_loss:
            best_loss, best_epoch, stale = val_loss, epoch, 0
            best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
        else:
            stale += 1
            if stale >= 4: break
    model.load_state_dict(best_state); model.eval()
    return model, best_epoch, best_loss


def calibrate(logits, targets):
    temperatures = (0.5, 0.75, 1.0, 1.5, 2.0, 3.0)
    losses = [float(F.cross_entropy(logits / temperature, targets)) for temperature in temperatures]
    index = min(range(len(temperatures)), key=lambda i: (losses[i], i))
    return {"temperature": temperatures[index], "validation_nll_before": losses[2], "validation_nll_after": losses[index],
            "grid": list(temperatures)}


def save_artifact(model, tokenizer, characters, calibration, path):
    path.mkdir(parents=True, exist_ok=True)
    weights = {key: tensor.detach().cpu().numpy() for key, tensor in model.state_dict().items()}
    np.savez_compressed(path / 'tensors.npz', **weights)
    metadata = {"version": 1, "vocabulary": list(tokenizer.vocabulary), "characters": list(characters),
                "temperature": calibration['temperature'], "scope": "experimental synthetic; no authorization"}
    (path / 'metadata.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def load_artifact(path):
    path = Path(path)
    meta = json.loads((path / 'metadata.json').read_text(encoding='utf-8'))
    vocab, characters, temperature = meta['vocabulary'], meta['characters'], meta['temperature']
    if (meta.get('version') != 1 or not isinstance(vocab, list) or not isinstance(characters, list) or
            not 2 <= len(vocab) <= 512 or len(characters) > 256 or
            any(not isinstance(c, str) or len(c) != 1 for c in characters) or len(set(characters)) != len(characters) or
            type(temperature) not in (int, float) or temperature not in (0.5, 0.75, 1.0, 1.5, 2.0, 3.0)):
        raise ValueError('Invalid artifact metadata')
    tokenizer = FrozenTokenizer(VocabularyConfig('word', '<pad>', '<unk>', (), 1, 512), tuple(vocab))
    model = WordCharacterBiGRU(len(vocab), len(characters))
    expected = model.state_dict()
    with np.load(path / 'tensors.npz', allow_pickle=False) as data:
        if set(data.files) != set(expected): raise ValueError('Invalid tensor keys')
        state = {}
        for key, reference in expected.items():
            tensor = data[key]
            if tensor.dtype != np.float32 or tuple(tensor.shape) != tuple(reference.shape) or not np.isfinite(tensor).all():
                raise ValueError('Invalid tensor shape or contents')
            state[key] = torch.from_numpy(tensor.copy())
    model.load_state_dict(state); model.eval()
    return model, tokenizer, tuple(characters), temperature


def infer_text(path, text):
    """Return a synthetic model candidate with spans; no actions or acceptance."""
    if not isinstance(text, str) or not text.strip() or len(text) > 512:
        raise ValueError('A bounded nonempty text is required')
    model, tokenizer, characters, temperature = load_artifact(path)
    tokens = tokenizer.encode(text)
    if not tokens or len(tokens) > 64 or any(len(t.text) > 64 for t in tokens):
        raise ValueError('Tokenization exceeds experimental limits')
    row = Row('inference', 'test', text, next(iter(INTENTS)), ())
    words, chars, mask, _, _ = batch_for([row], tokenizer, characters)
    with torch.inference_mode():
        intent, tags = model(words, chars, mask)
        probs = torch.softmax(intent[0] / temperature, dim=-1)
        spans = bio_ids_to_spans(text, tokens, decode(tags[0, :len(tokens)]), TAGS)
    return {"status": "experimental_candidate", "intent": list(INTENTS)[int(intent.argmax(-1).item())],
            "calibrated_probability": float(probs.max()),
            "entities": [{"type": span.entity_type, "start": span.start, "end": span.end,
                          "text": text[span.start:span.end]} for span in spans]}


def run_experiment(artifact_path):
    rows = examples(); tokenizer, characters, groups = prepare(rows)
    train_rows = [x for x in rows if x.split == 'train']
    val_rows = [x for x in rows if x.split == 'validation']
    test_rows = [x for x in rows if x.split == 'test']
    old_threads = torch.get_num_threads(); old_deterministic = torch.are_deterministic_algorithms_enabled()
    old_warn = torch.is_deterministic_algorithms_warn_only_enabled()
    runs, models = [], []
    try:
        torch.set_num_threads(1); torch.use_deterministic_algorithms(True)
        with torch.random.fork_rng(devices=[]):
            for seed in SEEDS:
                model, epoch, loss = train(seed, train_rows, val_rows, tokenizer, characters)
                val, logits, target = evaluate(model, val_rows, tokenizer, characters)
                calibration = calibrate(logits, target)
                runs.append({'seed': seed, 'best_epoch': epoch, 'validation_loss': loss,
                             'calibration': calibration, 'validation': val})
                models.append(model)
            # Model and temperature are selected solely from validation.
            selected = max(range(len(runs)), key=lambda i: (runs[i]['validation']['entity_exact_f1'], -runs[i]['validation_loss'], -i))
            for i, model in enumerate(models):
                test, _, _ = evaluate(model, test_rows, tokenizer, characters)
                runs[i]['test'] = test
            save_artifact(models[selected], tokenizer, characters, runs[selected]['calibration'], artifact_path)
    finally:
        torch.use_deterministic_algorithms(old_deterministic, warn_only=old_warn); torch.set_num_threads(old_threads)
    canonical = json.dumps([(x.group, x.split, x.text, x.intent) for x in rows], ensure_ascii=False, separators=(',', ':'))
    return {'scope': 'synthetic research only; not approved or deployable', 'dataset_sha256': sha256(canonical.encode()).hexdigest(),
            'split_counts': {'train': len(train_rows), 'validation': len(val_rows), 'test': len(test_rows)},
            'group_counts': {k: len(v) for k, v in groups.items()}, 'seeds': list(SEEDS),
            'torch_version': str(torch.__version__), 'numpy_version': np.__version__, 'python_version': platform.python_version(),
            'platform': platform.platform(), 'threads': 1,
            'configuration': {'architecture': 'word-character BiGRU', 'word_dropout': 0.2, 'embedding_word': 20,
                              'embedding_character': 12, 'hidden': 24, 'batch_size': 32, 'max_epochs': 12,
                              'patience': 4, 'lr': 0.006, 'weight_decay': 0.0001, 'gradient_clip': 1.0,
                              'decoder': 'BIO Viterbi', 'calibration': 'validation temperature grid on intent NLL'},
            'selection': 'best epoch by validation loss; model by validation exact entity F1 then loss',
            'selected_seed': runs[selected]['seed'], 'runs': runs,
            'aggregate': {split: {key: {'mean': statistics.fmean(r[split][key] for r in runs),
                                        'population_std': statistics.pstdev(r[split][key] for r in runs)}
                                  for key in ('intent_accuracy', 'entity_exact_f1')} for split in ('validation', 'test')},
            'limitations': ['synthetic repeated templates and entity patterns; not representative or production tested',
                            'complete entity values and template families disjoint, but individual words overlap',
                            'calibration is intent-only on small synthetic validation, no acceptance threshold',
                            'artifact is experimental, local, untrusted until verified, and does not execute actions']}


def main():
    import argparse
    parser = argparse.ArgumentParser(); parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    local = os.environ.get('LOCALAPPDATA')
    if not local: raise ValueError('LOCALAPPDATA is required for local model storage')
    artifact = Path(local) / 'AgendaVirtual' / 'ML' / 'experiments' / 'synthetic-wordchar-v1'
    result = run_experiment(artifact)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False)+'\n', encoding='utf-8')

if __name__ == '__main__': main()
