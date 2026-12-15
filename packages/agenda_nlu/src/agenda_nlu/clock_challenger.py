"""Descriptive whole-system clock challenger; no causal claim or promotion."""
import json
import torch
from .auto_pipeline import check, read, save
from .catalog_training_approval import verify_current
from .colloquial_probes import texts as colloquial_texts
from .context_entities import SHORT_TITLES
from .context_training import build, development
from .crf_inference import with_crf_entities
from .curation import encode, save_version
from .frame_cycle import read_snapshot
from .frame_dialogue import diagnostic_texts
from .frame_probes import _key
from .integral_evaluation import ARTIFACTS, DOCS, choose, outcomes, panels
from .integral_turn import components, predictors, strategy
from .literal_bio import VERSION, tags
from .pilot import digest, read_lines
from .training_clock_revision import INDEX_SHA, revise

DIAGNOSTICS = (
    ('Agenda una visita al planetario mañana a las 7 en punto de la mañana.', 'a las 7 en punto de la mañana'),
    ('Programa taller de papiroflexia el jueves a las 4 en punto de la tarde.', 'a las 4 en punto de la tarde'),
    ('Registra ensayo de maracas el viernes a las 8 en punto de la noche.', 'a las 8 en punto de la noche'),
    ('Apunta una muestra de relojes mañana a las 11 en punto de la mañana.', 'a las 11 en punto de la mañana'),
)


def challenger(models, raw):
    directory, creation = models['creation']
    def predict(selected, text):
        frame = creation(selected, text)
        if frame.get('status') != 'experimental_candidate' or frame.get('intent') != 'CREATE_EVENT':
            return frame
        return with_crf_entities(text, dict(status=frame['status'], intent=frame['intent'], entities=[]),
                                 raw, tags(), profile=SHORT_TITLES)
    return strategy(dict(models, creation=(directory, predict)), literal=True)


def diagnose(model):
    directory, predict = model
    results = []
    for text, value in DIAGNOSTICS:
        frame = predict(directory, text)
        start = text.index(value)
        exact = any(e['label'] == 'TIME' and e['start'] == start and e['end'] == start + len(value)
                    for e in frame.get('entities', []))
        results.append(dict(text_sha256=digest(text.encode('utf8')), expected_time_sha256=digest(value.encode('utf8')),
                            intent=frame.get('intent'), status=frame.get('status'), exact_time=exact))
    return results


def guard_diagnostics(rows, panel):
    guarded = {_key(r['text']) for r in rows}
    guarded.update(_key(r['text']) for values in panel.values() for r in values)
    guarded.update(_key(t) for t in [*colloquial_texts(), *diagnostic_texts()])
    keys = [_key(text) for text, _ in DIAGNOSTICS]
    if len(keys) != len(set(keys)) or guarded.intersection(keys):
        raise ValueError('Clock diagnostic overlaps protected development text')


def run():
    verify_current()
    specs = components()
    baseline_path = DOCS/'EVIDENCIA-INTEGRAL-V2.json'
    baseline = read(baseline_path)
    check(baseline['components'], specs)
    check(baseline['rule_version'], VERSION)
    check(baseline['selection']['preferred'], 'hybrid')
    items = panels()
    check(digest(encode([items])), baseline['panels_sha256'])
    history = read(DOCS/'EVIDENCIA-CONTRASTE-HORA.json')
    check(history['status'], 'BLOCKED')
    spec = specs['creation']
    check(history['expected_crf_sha256'], spec['crf_sha256'])
    root = ARTIFACTS/'frame-cycles'
    body = read_snapshot(ARTIFACTS/'weak'/('development-'+spec['input_sha256'][:16]+'.jsonl'))
    check(digest(body), spec['input_sha256'])
    rows = [json.loads(line) for line in body.decode('utf8').splitlines()]
    check({r['split'] for r in rows}, {'train', 'validation'})
    check(digest(encode([r for r in rows if r['split']=='validation'])), spec['validation_sha256'])
    check(sum(r['split']=='train' for r in rows), 2221)
    index_raw = (ARTIFACTS/'weak'/'partitions.json').read_bytes()
    check(digest(index_raw), INDEX_SHA)
    index = json.loads(index_raw)
    forbidden = {v['group'] for v in index.values() if v['split'] != 'train'}
    forbidden.update(r['group'] for r in rows if r['split']=='validation')
    guarded_rows = []
    for name, component in specs.items():
        folder = ARTIFACTS/('weak' if name == 'creation' else 'frame-cycles')
        path = folder/('development-'+component['input_sha256'][:16]+'.jsonl')
        data = path.read_bytes()
        if digest(data) != component['input_sha256']:
            data = data.replace(b'\r\n', b'\n')
        check(digest(data), component['input_sha256'])
        guarded_rows.extend(read_lines(path))
    guard_diagnostics(guarded_rows, items)
    revised, changes = revise(rows, forbidden)
    check(len(changes), 11)
    check(digest(encode([r for r in revised if r['split']=='validation'])), spec['validation_sha256'])
    dataset = save_version(root, 'development', encode(revised))
    meta = dict(input_sha256=dataset['sha256'], validation_sha256=spec['validation_sha256'], train_count=2221)
    records = development(root, meta)
    folder = build(root, meta, records, profile=SHORT_TITLES)
    model = read(folder/'hybrid.json')
    raw = (folder/'entities.crfsuite').read_bytes()
    check(model['crf_sha256'], digest(raw))
    fp = predictors(ARTIFACTS, int8=False)
    quant = predictors(ARTIFACTS, int8=True)
    trial = outcomes(items, challenger(fp, raw), challenger(quant, raw))
    comparison = choose(baseline['results']['hybrid'], trial)
    before = diagnose(strategy(quant, literal=True))
    after = diagnose(challenger(quant, raw))
    report = dict(scope='Descriptive complete development systems; causal attribution prohibited.',
                  baseline_sha256=digest(baseline_path.read_bytes()), components=specs,
                  panels_sha256=baseline['panels_sha256'], original_control=history,
                  dataset=dataset, corrections=changes, decoder=dict(profile=SHORT_TITLES,
                  directory=folder.name, crf_sha256=digest(raw), train_count=2221),
                  results=trial, comparison=comparison,
                  diagnostics=dict(cases=DIAGNOSTICS, baseline=before, challenger=after,
                                   diagnostic_sha256=digest(encode([DIAGNOSTICS])),
                                   guarded_components={k: v['input_sha256'] for k, v in specs.items()}),
                  causal_attribution=False, activated=False, promoted=False, publication_authorized=False,
                  test_evaluated=False, holdout_evaluated=False)
    save(DOCS/'EVIDENCIA-SISTEMA-HORA.json', report)
    return report


if __name__ == '__main__':
    torch.set_num_threads(1)
    print(run()['comparison'], flush=True)
