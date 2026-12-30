"""Versioned train-only correction of explicit clock-expression spans."""
from copy import deepcopy
import json
import re

from .auto_pipeline import check, save
from .bio_alignment import EntitySpan, bio_ids_to_spans, spans_to_bio_ids
from .catalog_training_approval import verify_current
from .curation import checked, encode, save_version
from .integral_evaluation import ARTIFACTS, DOCS, development
from .integral_turn import components
from .pilot import digest, read_lines
from .tokenizers import TokenSpan, _tokens

VERSION = 'training-clock-revision-es-v1'
INDEX_SHA = 'a57c144fdebfbef5505befda2901fa28f8556961e3ce87fa8c214f2bdbcc652d'
CLOCK = re.compile(r'\ba\s+las?\s+\d{1,2}\s+en\s+punto\s+de\s+la\s+(?:mañana|tarde|noche)\b', re.I)
PREFIX = re.compile(r'a\s+las?\s+\d{1,2}', re.I)


def validate_bio(row):
    tokens = [TokenSpan(value, start, end, 0) for value, start, end in _tokens(row['text'], 'word')]
    spans = tuple(sorted((EntitySpan(e['start'], e['end'], e['label']) for e in row['entities']),
                         key=lambda e: (e.start, e.end)))
    labels = {'O': 0}
    for kind in sorted({e.entity_type for e in spans}):
        labels['B-' + kind] = len(labels)
        labels['I-' + kind] = len(labels)
    ids = spans_to_bio_ids(row['text'], tokens, spans, labels)
    if bio_ids_to_spans(row['text'], tokens, ids, labels) != spans:
        raise ValueError('BIO roundtrip mismatch')


def revise(rows, forbidden_groups):
    result = deepcopy(rows)
    changes = []
    for row in result:
        if (row['split'] != 'train' or row['intent'] != 'CREATE_EVENT'
                or row.get('source') != 'curated-es-v2/agreement'
                or row.get('reviewed_by_human') is not False):
            continue
        if row['group'] in forbidden_groups:
            raise ValueError('Training group overlaps protected partition')
        for match in CLOCK.finditer(row['text']):
            candidates = [e for e in row['entities'] if e['label'] == 'TIME'
                          and e['start'] == match.start() and e['end'] < match.end()
                          and PREFIX.fullmatch(e['value'])]
            if len(candidates) != 1:
                continue
            entity = candidates[0]
            if row['text'][entity['start']:entity['end']] != entity['value']:
                raise ValueError('Invalid original literal')
            if any(e is not entity and e['start'] < match.end() and match.start() < e['end']
                   for e in row['entities']):
                raise ValueError('Clock extension overlaps another label')
            original_sha = digest(encode([row]))
            old_end = entity['end']
            entity['end'] = match.end()
            entity['value'] = row['text'][entity['start']:entity['end']]
            checked(row)
            validate_bio(row)
            row['clock_revision'] = dict(version=VERSION, method='literal-en-punto-extension-v1',
                source=row['source'], original_sha256=original_sha, start=entity['start'],
                prior_end=old_end, end=entity['end'], reviewed_by_human=False)
            changes.append(dict(id=row['id'], original_sha256=original_sha, start=entity['start'],
                                prior_end=old_end, end=entity['end']))
    return result, changes


def prepare():
    verify_current()
    rows, validation = development()
    specs = components()
    validation_sha = digest(encode(validation))
    check(validation_sha, specs['secondary']['validation_sha256'])
    raw = (ARTIFACTS / 'weak' / 'partitions.json').read_bytes()
    check(digest(raw), INDEX_SHA)
    index = json.loads(raw)
    forbidden = {v['group'] for v in index.values() if v['split'] != 'train'}
    forbidden.update(r['group'] for r in validation)
    revised, changes = revise(rows, forbidden)
    if not changes:
        raise ValueError('No eligible clock corrections')
    check(digest(encode([r for r in revised if r['split'] == 'validation'])), validation_sha)
    # Compare train IDs and old annotations only; never inspect independent splits.
    changed_ids = {c['id'] for c in changes}
    presence = {}
    for name, spec in specs.items():
        root = ARTIFACTS / ('weak' if name == 'creation' else 'frame-cycles')
        path = root / ('development-' + spec['input_sha256'][:16] + '.jsonl')
        body = path.read_bytes()
        if digest(body) != spec['input_sha256']:
            body = body.replace(b'\r\n', b'\n')
        check(digest(body), spec['input_sha256'])
        matches = [r for r in read_lines(path) if r['split'] == 'train' and r['id'] in changed_ids]
        presence[name] = dict(input_sha256=spec['input_sha256'], present_ids=sorted(r['id'] for r in matches),
                              unchanged_source_ids=sorted(r['id'] for r in matches if digest(encode([r])) in
                                  {c['original_sha256'] for c in changes}))
    version = save_version(ARTIFACTS / 'frame-cycles', 'development', encode(revised))
    report = dict(version=VERSION, method='literal-en-punto-extension-v1', source='curated-es-v2/agreement',
                  input_sha256=specs['secondary']['input_sha256'], validation_sha256=validation_sha,
                  partition_index_sha256=INDEX_SHA, dataset=version, corrections=changes,
                  components=presence, reviewed_by_human=False, trained=False,
                  limitations=['Weak literal boundary correction; other annotation errors are not assessed.'])
    save(DOCS / 'EVIDENCIA-REVISION-HORA.json', report)
    return report


if __name__ == '__main__':
    print(len(prepare()['corrections']))
