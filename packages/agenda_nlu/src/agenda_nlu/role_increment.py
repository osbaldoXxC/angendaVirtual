"""Deterministic train-only weak paraphrases for a development CRF."""
from collections import Counter
import json
import re

from .auto_pipeline import check, save
from .colloquial_probes import texts as colloquial_texts
from .colloquial_evaluation import REPLIES, TURNS, EXTERNAL
from .curation import checked, encode, save_version
from .frame_dialogue import diagnostic_texts
from .frame_evaluation import CASES
from .frame_probes import _key
from .integral_evaluation import ARTIFACTS, DOCS, panels
from .integral_turn import components
from .pilot import digest, read_lines

VERSION = 'role-increment-es-v1'
BASE = 'c4f0bd1ea8ec7141'
INDEX_SHA = 'a57c144fdebfbef5505befda2901fa28f8556961e3ce87fa8c214f2bdbcc652d'
GROUPS = {
    'CHECK_AVAILABILITY': {'slot-6d3fadf817905f019ac7', 'slot-f35428eaa7658c124264', 'slot-ea7f39ff9d7dec59f926'},
    'UPDATE_EVENT': {'slot-0775ee7cb0b3af2b408e', 'slot-d40663c46ca4dc423555', 'slot-80f093c29e3f5bd7c30c', 'slot-f20c5646043396a54959', 'FRAME-eeb758a144f9e375503b', 'FRAME-26d3f8ab1ebc6c428928'},
}
PATTERNS = {
    'CHECK_AVAILABILITY': ('Consulta si hay disponibilidad para {DATE} a las {TIME}.',
                           'Verifica si tengo espacio a las {TIME} para {DATE}.'),
    'UPDATE_EVENT': ('Cambia el sitio de {EVENT_REFERENCE} por {LOCATION}.',
                     'Para {EVENT_REFERENCE} el lugar ahora será en {LOCATION}.'),
}


def render(row, pattern):
    values = {e['label']: e['value'] for e in row['entities']}
    labels = re.findall(r'\{([A-Z_]+)\}', pattern)
    if len(values) != len(row['entities']) or set(labels) != set(values) or len(labels) != len(values):
        raise ValueError('Unexpected source slots')
    parts = re.split(r'(\{[A-Z_]+\})', pattern)
    text, entities = '', []
    for part in parts:
        if part.startswith('{') and part.endswith('}'):
            label = part[1:-1]
            value = values[label]
            start = len(text)
            text += value
            entities.append(dict(label=label, start=start, end=len(text), value=value))
        else:
            text += part
    return text, entities


def guarded_pattern(pattern, protected):
    """Reserve complete paraphrase shapes appearing in any protected text."""
    tokens = _key(pattern).split()
    expression = r'\s+'.join('.+?' if token in {'date', 'time', 'event_reference', 'location'}
                              else re.escape(token) for token in tokens)
    matcher = re.compile(expression)
    return any(matcher.fullmatch(_key(text)) for text in protected)


def augment(rows, protected, index):
    occupied = {_key(r['text']) for r in rows} | {_key(t) for t in protected}
    hashes = {v['text_sha256'] for v in index.values()}
    ids = {r['id'] for r in rows} | set(index)
    nontrain = {v['group'] for v in index.values() if v['split'] != 'train'}
    nontrain.update(r['group'] for r in rows if r['split'] != 'train')
    guarded = protected + [r['text'] for r in rows if r['split'] == 'validation']
    patterns = {intent: [p for p in choices if not guarded_pattern(p, guarded)]
                for intent, choices in PATTERNS.items()}
    added = []
    for row in rows:
        intent = row['intent']
        if (row['split'] != 'train' or row.get('reviewed_by_human') is not False
                or intent not in GROUPS or row['group'] not in GROUPS[intent]
                or row['group'] in nontrain):
            continue
        for pattern in patterns[intent]:
            text, entities = render(row, pattern)
            text_hash = digest(text.encode('utf8'))
            identity = 'ROLE-' + digest((row['id'] + '\0' + pattern).encode('utf8'))[:24]
            if _key(text) in occupied or text_hash in hashes or identity in ids:
                continue
            item = dict(id=identity, group=row['group'], split='train', text=text,
                        intent=intent, entities=entities, reviewed_by_human=False,
                        source=VERSION, annotation_method='literal-source-paraphrase-v1',
                        text_sha256=text_hash, pattern_sha256=digest(pattern.encode('utf8')),
                        source_id=row['id'], source_sha256=digest(encode([row])),
                        source_text_sha256=digest(row['text'].encode('utf8')),
                        source_origin=row['source'], source_method=row.get('annotation_method', row['source']))
            checked(item)
            added.append(item)
            occupied.add(_key(text)); hashes.add(text_hash); ids.add(identity)
    return rows + added


def prepare():
    from .catalog_training_approval import verify_current
    verify_current()
    primary = components()['primary']
    check(primary['input_sha256'][:16], BASE)
    root = ARTIFACTS / 'frame-cycles'
    path = root / ('development-' + BASE + '.jsonl')
    check(digest(path.read_bytes()), primary['input_sha256'])
    rows = list(read_lines(path))
    check(digest(encode([r for r in rows if r['split'] == 'validation'])), primary['validation_sha256'])
    data = (ARTIFACTS / 'weak' / 'partitions.json').read_bytes()
    check(digest(data), INDEX_SHA)
    index = json.loads(data)
    panel = panels()
    protected = [r['text'] for entries in panel.values() for r in entries]
    protected.extend([*colloquial_texts(), *diagnostic_texts(), *REPLIES, *TURNS, *EXTERNAL, *CASES])
    result = augment(rows, protected, index)
    check(digest(encode([r for r in result if r['split'] == 'validation'])), primary['validation_sha256'])
    extra = result[len(rows):]
    counts = Counter(r['intent'] for r in extra)
    if set(counts) != set(GROUPS):
        raise ValueError('No eligible examples for each target intent')
    version = save_version(root, 'development', encode(result))
    meta = dict(input_sha256=version['sha256'], validation_sha256=primary['validation_sha256'],
                train_count=sum(r['split'] == 'train' for r in result))
    save(DOCS / 'EVIDENCIA-INCREMENTO-ROLES.json', dict(version=VERSION, base_sha256=primary['input_sha256'],
         partition_index_sha256=INDEX_SHA, dataset=version, generated_by_intent=dict(sorted(counts.items())),
         **meta, reviewed_by_human=False, test_evaluated=False, holdout_evaluated=False, trained=False))
    return meta
