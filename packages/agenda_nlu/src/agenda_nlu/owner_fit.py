"""Local retraining after caller-verified owner corrections; no promotion or test evaluation."""
from hashlib import sha256
from pathlib import Path
import json
import os
import shutil
import tempfile

import torch
from torch.nn import functional as F

from . import weak_training as w
from .weak_augmentation_experiment import check_isolation, read_train_validation


def _digest(path):
    return sha256(Path(path).read_bytes()).hexdigest()


def run(directory, development_path):
    """Train one fixed configuration on train, select and calibrate on validation.

    Caller must authenticate signed corrections before calling. This function
    cannot verify signatures, prove reviewer identity, approve deployment, or
    assert human review of weak examples. Outputs are local, immutable versions.
    """
    base, source = Path(directory), Path(development_path)
    source_hash = _digest(source)
    prior = json.loads((base / 'report.json').read_text(encoding='utf-8'))
    selected, seed = prior['selected_configuration'], prior['selected_seed']
    choices = [(arch, dropout) for name, arch, dropout in w.CONFIGS if name == selected]
    if len(choices) != 1 or seed not in w.SEEDS:
        raise ValueError('Original selected configuration and seed required')
    architecture, dropout = choices[0]
    rows = read_train_validation(source)
    check_isolation(rows)
    if not any(row.split == 'train' and row.source.startswith('owner/') for row in rows):
        raise ValueError('No owner-corrected train examples')
    identity = {'development_sha256':source_hash, 'selected_configuration':selected, 'seed':seed,
                'method':'owner-fit-v1', 'torch_version':str(torch.__version__),
                'trainer_sha256':_digest(Path(w.__file__)), 'adapter_sha256':_digest(Path(__file__)),
                'catalog_sha256':_digest(Path(w.__file__).with_name('semantic_catalog.json'))}
    version = sha256(json.dumps(identity, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    output = base / 'owner-fits' / version
    if output.exists():
        report = json.loads((output / 'report.json').read_text(encoding='utf-8'))
        if (report.get('identity') != identity or report.get('metadata_sha256') != _digest(output / 'metadata.json')
                or report.get('tensors_sha256') != _digest(output / 'tensors.npz')):
            raise ValueError('Existing version is incomplete or changed')
        return {'status':'existing', 'directory':str(output), 'digest':version, 'report':report}
    tokenizer, chars, names, tags, encoded = w.prepare(rows)
    train = [item for item in encoded if item[0].split == 'train']
    validation = [item for item in encoded if item[0].split == 'validation']
    w._VOCAB_SIZE, w._CHAR_COUNT = len(tokenizer.vocabulary), len(chars)
    threads, deterministic = torch.get_num_threads(), torch.are_deterministic_algorithms_enabled()
    warn = torch.is_deterministic_algorithms_warn_only_enabled()
    output.parent.mkdir(parents=True, exist_ok=True)
    temp = Path(tempfile.mkdtemp(prefix='.owner-fit-', dir=output.parent))
    try:
        torch.set_num_threads(1)
        torch.use_deterministic_algorithms(True)
        with torch.random.fork_rng(devices=[]):
            model, epoch, best_loss = w.fit(seed, architecture, dropout, train, validation, names, len(tags))
            metrics, logits, labels, _ = w.evaluate(model, validation, names, tags)
            losses = [float(F.cross_entropy(logits / temperature, labels)) for temperature in w.TEMPERATURES]
            temperature = w.TEMPERATURES[min(range(len(losses)), key=lambda index: losses[index])]
            w.write_artifact(temp, model, tokenizer, chars, names, tags, architecture, temperature)
        report = {'identity':identity, 'train_count':len(train), 'validation_count':len(validation),
                  'best_epoch':epoch, 'validation_loss':best_loss, 'validation_metrics':metrics,
                  'calibration':{'temperature':temperature, 'validation_nll':min(losses)},
                  'test_evaluated':False, 'holdout_evaluated':False,
                  'scope':'experimental; signed correction verification belongs to caller; no deployment approval',
                  'metadata_sha256':_digest(temp / 'metadata.json'), 'tensors_sha256':_digest(temp / 'tensors.npz')}
        (temp / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False)+'\n', encoding='utf-8')
        os.rename(temp, output)
    finally:
        torch.use_deterministic_algorithms(deterministic, warn_only=warn)
        torch.set_num_threads(threads)
        if temp.exists():
            shutil.rmtree(temp)
    return {'status':'trained', 'directory':str(output), 'digest':version, 'report':report}
