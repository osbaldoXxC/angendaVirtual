"""Reproducibility gate for the creation CRF clock comparison.

A mismatched control blocks fitting or scoring any corrected candidate.
"""
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory

from .auto_pipeline import check, read, save
from .catalog_training_approval import verify_current
from .context_entities import CONFIG, SHORT_TITLES
from .context_training import train
from .frame_cycle import read_snapshot
from .integral_evaluation import ARTIFACTS, DOCS
from .integral_turn import components
from .pilot import digest
from .weak_training import load_records


def control_result(expected, reproduced):
    if expected != reproduced:
        return dict(status='BLOCKED', reason='creation_control_crf_not_byte_reproducible',
                    expected_crf_sha256=expected, reproduced_crf_sha256=reproduced,
                    comparable=False, candidate_trained=False, evaluated=False, promoted=False)
    return dict(status='CONTROL_REPRODUCED', expected_crf_sha256=expected,
                reproduced_crf_sha256=reproduced, comparable=True,
                candidate_trained=False, evaluated=False, promoted=False)


def record_control(expected, reproduced, spec, train_count):
    result = control_result(expected, reproduced)
    result.update(corpus_sha256=spec['input_sha256'], validation_sha256=spec['validation_sha256'],
                  crf_profile=SHORT_TITLES, train_count=train_count,
                  recipe=dict(c1=CONFIG.c1, c2=CONFIG.c2, max_iterations=CONFIG.max_iterations,
                              all_possible_transitions=CONFIG.all_possible_transitions),
                  pycrfsuite_version=version('python-crfsuite'),
                  limitation='The recorded control metadata lacks its full training recipe; byte mismatch does not identify the cause.',
                  test_evaluated=False, holdout_evaluated=False)
    save(DOCS/'EVIDENCIA-CONTRASTE-HORA.json', result)
    return result


def reproduce_control():
    verify_current()
    spec = components()['creation']
    check(spec['crf_input_sha256'], spec['input_sha256'])
    root = ARTIFACTS/'weak'
    body = read_snapshot(root/('development-'+spec['input_sha256'][:16]+'.jsonl'))
    check(digest(body), spec['input_sha256'])
    directory = root/spec['crf_directory']
    meta = read(directory/'hybrid.json')
    check(meta['input_sha256'], spec['input_sha256'])
    check(meta['profile'], SHORT_TITLES)
    check(meta['crf_sha256'], spec['crf_sha256'])
    check(digest((directory/'entities.crfsuite').read_bytes()), spec['crf_sha256'])
    with TemporaryDirectory() as tmp:
        path = Path(tmp)/'development.jsonl'
        path.write_bytes(body)
        rows, sha = load_records(path, development_only=True)
        check(sha, spec['input_sha256'])
        training = [r for r in rows if r.split == 'train']
        check(len(training), meta['train'])
        raw, _ = train(training, profile=SHORT_TITLES)
    result = record_control(spec['crf_sha256'], digest(raw), spec, len(training))
    if not result['comparable']:
        return result
    # This module does not proceed automatically: a successful future reproduction
    # requires implementation of the paired candidate and guarded diagnostics.
    return result


if __name__ == '__main__':
    print(reproduce_control())
