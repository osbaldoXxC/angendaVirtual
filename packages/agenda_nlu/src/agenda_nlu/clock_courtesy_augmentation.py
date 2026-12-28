"""Deterministic weak, train-only examples for clock and courtesy boundaries."""
from collections import Counter
import json
from unicodedata import normalize

from .auto_pipeline import check, save
from .curation import checked, encode, save_version
from .integral_evaluation import ARTIFACTS, DOCS, development
from .pilot import digest
from .training_clock_revision import INDEX_SHA, revise, validate_bio

VERSION = 'clock-courtesy-train-es-v1'
TITLES = ('revisión de planos', 'consulta dental', 'ensayo de coro', 'taller de cerámica',
          'sesión de lectura', 'reunión de proyecto', 'clase de dibujo', 'visita técnica')
PLACES = ('biblioteca central', 'sala norte', 'consultorio', 'taller municipal',
          'auditorio', 'oficina principal', 'centro cultural', 'salón de actos')
VERBS = ('Agenda', 'Programa', 'Crea')
COURTESIES = ('por favor', 'gracias', 'por favor, gracias', '')


def normalized(text):
    return ' '.join(normalize('NFKC', text).casefold().split())


def generate():
    rows = []
    for i, (title, place) in enumerate(zip(TITLES, PLACES, strict=True)):
        group = 'clock-courtesy-' + digest((VERSION + '/' + str(i)).encode())[:24]
        for verb in VERBS:
            for courtesy in COURTESIES:
                pieces = [(None, verb + ' «'), ('EVENT_TITLE', title), (None, '» el '),
                          ('DATE', f'2032-05-{i + 1:02d}'), (None, ' '),
                          ('TIME', f'a las {i + 1} en punto de la ' + ('mañana' if i < 4 else 'tarde')),
                          (None, ' en '), ('LOCATION', place),
                          (None, (', ' + courtesy if courtesy else '') + '.')]
                text = ''; entities = []
                for label, value in pieces:
                    start = len(text); text += value
                    if label:
                        entities.append(dict(label=label, start=start, end=len(text), value=value))
                text_sha = digest(text.encode())
                identity = 'clock-' + digest((group + '\n' + normalized(text)).encode())
                provenance = dict(id=identity, source=VERSION, template_family=group,
                                  split_group=group, scenario_group='synthetic_clock_courtesy',
                                  text_sha256=text_sha)
                row = checked(dict(id=identity, group=group, split='train', text=text,
                                   text_sha256=text_sha, intent='CREATE_EVENT', entities=entities,
                                   source=VERSION, provenance=provenance, annotation_method=VERSION,
                                   reviewed_by_human=False))
                validate_bio(row)
                rows.append(row)
    return rows


def isolated(proposed, development_rows, index):
    """Suppress entire families on collision; protected text is never loaded."""
    occupied = {normalized(r['text']) for r in development_rows}
    hashes = {v['text_sha256'] for v in index.values()}
    ids = set(index) | {r['id'] for r in development_rows}
    groups = {v['group'] for v in index.values()} | {r['group'] for r in development_rows}
    blocked, seen_text, seen_ids = set(), {}, {}
    for row in proposed:
        norm = normalized(row['text'])
        if (row['split'] != 'train' or row['source'] != VERSION or row['reviewed_by_human'] is not False
                or row['text_sha256'] != digest(row['text'].encode())):
            raise ValueError('Invalid synthetic record')
        checked(row); validate_bio(row)
        if (norm in occupied or row['text_sha256'] in hashes or row['id'] in ids
                or row['group'] in groups or norm in seen_text or row['id'] in seen_ids):
            blocked.add(row['group'])
        if norm in seen_text:
            blocked.add(seen_text[norm])
        if row['id'] in seen_ids:
            blocked.add(seen_ids[row['id']])
        seen_text[norm] = row['group']; seen_ids[row['id']] = row['group']
    return [r for r in proposed if r['group'] not in blocked]


def prepare(*, fit_crf=False):
    rows, validation = development()
    raw = (ARTIFACTS / 'weak' / 'partitions.json').read_bytes()
    check(digest(raw), INDEX_SHA)
    index = json.loads(raw)
    forbidden = {v['group'] for v in index.values() if v['split'] != 'train'}
    forbidden.update(r['group'] for r in validation)
    revised, changes = revise(rows, forbidden)
    proposed = generate()
    extra = isolated(proposed, revised, index)
    if not extra:
        raise ValueError('No isolated synthetic families')
    validation_sha = digest(encode(validation))
    check(digest(encode([r for r in revised + extra if r['split'] == 'validation'])), validation_sha)
    root = ARTIFACTS / 'frame-cycles'
    dataset = save_version(root, 'development', encode(revised + extra))
    report = dict(version=VERSION, dataset=dataset, validation_sha256=validation_sha,
                  partition_index_sha256=INDEX_SHA, added=len(extra), excluded=len(proposed)-len(extra),
                  groups=len({r['group'] for r in extra}), added_sha256=digest(encode(extra)),
                  roles=dict(Counter(e['label'] for r in extra for e in r['entities'])),
                  clock_corrections=len(changes), reviewed_by_human=False, trained=fit_crf,
                  limitations=['Weak synthetic labels; no human review.',
                    'Protected partition collisions checked using index hashes and groups; normalized similarity cannot be checked without protected text.',
                    'CRF training rebuilds from scratch; it does not fine-tune the checkpoint.'])
    if fit_crf:
        from .refined_experiment import store_entities
        from .weak_training import load_records
        records, sha = load_records(root / dataset['file'], development_only=True)
        check(sha, dataset['sha256'])
        store_entities(root, records, sha)
    save(DOCS / 'EVIDENCIA-AUMENTO-HORA-CORTESIA.json', report)
    return report


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--fit-crf', action='store_true', help='Rebuild the experimental CRF from the augmented training split')
    print(json.dumps(prepare(fit_crf=parser.parse_args().fit_crf), ensure_ascii=False, sort_keys=True))
