"""Refit the frozen internal sweep winner on the extended development train.

Validation is reporting only. No test, holdout, activation or model selection occurs.
"""
from dataclasses import asdict
from pathlib import Path
from statistics import fmean, pstdev

import torch

from .auto_pipeline import check, read, save
from .colloquial_cycle import candidate_path, datasets
from .colloquial_sweep import (DOCS, GRID, LAB, PARENT, RECIPE, ROOT, SEEDS, batches,
                               fingerprint, fit_one, partition)
from .curation import encode
from .frame_cycle import checked_cycle, development
from .models import ModelConfig
from .pilot import digest
from .weak_training import prepare


def verify_sweep():
    """Rebuild the recorded design and verify all stored runs and selection."""
    from . import colloquial_sweep
    check(SEEDS, (101, 202, 303, 404, 505))
    train, internal = partition()
    tokenizer, _, names, tags, _ = prepare(train + internal)
    design = dict(parent=PARENT, recipe=RECIPE, train=len(train), internal=len(internal),
                  fit_order=fingerprint([r.id for r in train]), excluded=fingerprint([r.id for r in internal]),
                  vocabulary=fingerprint(list(tokenizer.vocabulary)), labels=fingerprint([names, tags]),
                  source=digest(Path(colloquial_sweep.__file__).read_bytes().replace(b'\r\n', b'\n')))
    key = fingerprint(design)
    evidence = read(DOCS / 'EVIDENCIA-ARQUITECTURAS-COLOQUIAL.json')
    check(evidence['design'], design)
    check(read(LAB / ('design-' + key[:24] + '.json')), design)
    for flag in ('external_validation_evaluated', 'test_evaluated', 'holdout_evaluated', 'activated'):
        check(evidence[flag], False)
    trials = evidence['trials']
    check([(t['architecture'], t['dropout']) for t in trials], GRID)
    for trial in trials:
        config = ModelConfig(len(tokenizer.vocabulary), 0, len(names), len(tags), RECIPE['embedding'],
                             RECIPE['hidden'], RECIPE['layers'], trial['dropout'], RECIPE['heads'],
                             RECIPE['feedforward'], RECIPE['max_positions'])
        check(len(trial['runs']), len(SEEDS))
        for seed, run in zip(SEEDS, trial['runs'], strict=True):
            identity = dict(design=key, architecture=trial['architecture'], config=asdict(config), seed=seed)
            check(run['identity'], identity)
            directory = LAB / ('joint-' + fingerprint(identity)[:24])
            if directory.is_symlink() or directory.resolve().parent != LAB.resolve():
                raise ValueError('Invalid sweep checkpoint path')
            check(run['directory'], directory.name)
            check(read(directory / 'metrics.json'), run)
            check(digest((directory / 'weights.npz').read_bytes()), run['sha256'])
        summary = {}
        for metric in trial['runs'][0]['metrics']:
            values = [r['metrics'][metric] for r in trial['runs']]
            summary[metric] = dict(mean=fmean(values), sd=pstdev(values))
        check(trial['summary'], summary)
    winner = max(trials, key=lambda t: tuple(t['summary'][k]['mean'] for k in
                 ('exact_frames', 'entity_micro_f1', 'intent_correct')))
    check(evidence['selected'], [winner['architecture'], winner['dropout']])
    check(evidence['selected'], ['bigru', .1])
    return key


def refit():
    sweep_key = verify_sweep()
    base, _, rows, delta, _ = datasets()
    cycle = checked_cycle(candidate_path(rows), base, rows, delta)
    sha = digest(encode(rows))
    check(cycle['dataset']['sha256'], sha)
    model = cycle['models']['mean']
    check(model['input_sha256'], sha)
    parsed = development(ROOT, model)
    train = [row for row in parsed if row.split == 'train']
    valid = [row for row in parsed if row.split == 'validation']
    if not train or not valid or len(train) + len(valid) != len(parsed):
        raise ValueError('Expected nonempty train and validation development partitions')
    tokenizer, _, names, tags, encoded = prepare(train + valid)
    vocabulary = list(tokenizer.vocabulary)
    design = dict(dataset_sha256=sha, sweep_design=sweep_key, recipe=RECIPE,
                  train=len(train), validation=len(valid), fit_order=fingerprint([r.id for r in train]),
                  validation_order=fingerprint([r.id for r in valid]), vocabulary=fingerprint(vocabulary),
                  labels=fingerprint([names, tags]), purpose='full-train-refit-validation-report-only-v1')
    config = ModelConfig(len(vocabulary), 0, len(names), len(tags), RECIPE['embedding'], RECIPE['hidden'],
                         RECIPE['layers'], .1, RECIPE['heads'], RECIPE['feedforward'], RECIPE['max_positions'])
    train_batches = batches(encoded[:len(train)], names)
    valid_batches = batches(encoded[len(train):], names)
    runs = []
    for seed in SEEDS:
        identity = dict(design=fingerprint(design), architecture='bigru', config=asdict(config), seed=seed)
        run = fit_one(identity, train_batches, valid_batches, names, tags)
        runs.append(run)
        print('refit', seed, run['metrics']['exact_frames'], flush=True)
    report = dict(dataset_sha256=sha, design=design, names=list(names), tags=tags, vocabulary=vocabulary,
                  runs=runs, validation_report_only=True, test_evaluated=False, holdout_evaluated=False,
                  activated=False)
    path = LAB / 'refit.json'
    if path.exists():
        check(read(path), report)
    else:
        save(path, report)
    return report


if __name__ == '__main__':
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    LAB.mkdir(parents=True, exist_ok=True)
    lock = LAB / 'refit.lock'
    lock.touch(exist_ok=False)
    try:
        refit()
    finally:
        lock.unlink()
