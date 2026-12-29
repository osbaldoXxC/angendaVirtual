"""Train an intent-conditioned CRF with the existing literal BIO tag set."""
import hashlib
import json
import platform
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory

import pycrfsuite

from .auto_pipeline import check, read, save
from .bio_alignment import spans_to_bio_ids
from .context_entities import PROFILE, PROFILES, CONFIG, profile_features, tokens_of
from .curation import encode
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .semantic_catalog import load_catalog
from .weak_augmentation_experiment import check_isolation
from .weak_training import Record, load_records

DOCS = Path(__file__).resolve().parents[4]/"docs/ml"


def train(training, *, predictions=None, profile=PROFILE, recipe=None):
    if not isinstance(training,list) or not training:
        raise ValueError("Expected training records")
    from .scope_policy import require_training_scope
    if any(not isinstance(row,Record) for row in training):
        raise ValueError("Invalid training record")
    require_training_scope(training)
    catalog = load_catalog()
    tags = {"O":0}
    for role in sorted(catalog["entities"]):
        for prefix in ("B-","I-"):
            tags[prefix+role] = len(tags)
    labels = list(tags)
    trainer = pycrfsuite.Trainer(algorithm="lbfgs", verbose=False)
    trainer.set_params({"c1":CONFIG.c1,"c2":CONFIG.c2,"max_iterations":CONFIG.max_iterations,
                        "feature.possible_transitions":CONFIG.all_possible_transitions})
    stream = hashlib.sha256()
    seen = set()
    count = 0
    for row in training:
        if (not isinstance(row,Record) or row.split!="train" or row.id in seen or
                not row.id or not row.group or not row.text.strip() or len(row.text)>512 or
                row.intent not in catalog["intents"] or (row.intent=="OUT_OF_SCOPE" and row.spans)):
            raise ValueError("Invalid training record")
        seen.add(row.id)
        # Rejections participate only in intent training. No entity decoder runs for them.
        if row.intent=="OUT_OF_SCOPE":
            continue
        tokens = tokens_of(row.text)
        bio = spans_to_bio_ids(row.text,tokens,row.spans,tags)
        intent = row.intent if predictions is None else predictions.get(row.id)
        if intent not in catalog["intents"]:
            raise ValueError("Missing or unknown out-of-fold intent")
        features = profile_features(row.text, tokens, intent, profile)
        sequence = [labels[i] for i in bio]
        if recipe is not None:
            # Feature insertion order affects the native trainer's attribute IDs.
            record = json.dumps([row.id, features, sequence], ensure_ascii=False,
                                separators=(",", ":"), allow_nan=False).encode("utf-8")
            stream.update(record + b"\n")
        trainer.append(features, sequence)
        count += 1
    if predictions is not None and set(predictions)!=seen:
        raise ValueError("Unexpected predictions outside training")
    if not count:
        raise ValueError("No usable entity examples")
    with TemporaryDirectory() as temp:
        path = Path(temp)/"context.crfsuite"
        trainer.train(str(path))
        raw = path.read_bytes()
        if recipe is not None:
            recipe.update(
                version=1, algorithm="lbfgs", parameters=trainer.get_params(),
                feature_profile=profile, appended_sequences=count,
                ordered_features_labels_sha256=stream.hexdigest(),
                python=platform.python_version(), platform=platform.system(), machine=platform.machine(),
                python_crfsuite=version("python-crfsuite"),
                native_extension_sha256=digest(Path(pycrfsuite._pycrfsuite.__file__).read_bytes()),
                crf_sha256=digest(raw),
            )
        return raw, tags


def development(root, model):
    sha = model["input_sha256"]
    if len(sha)!=64 or any(c not in "0123456789abcdef" for c in sha):
        raise ValueError("Invalid development source")
    path = root/("development-"+sha[:16]+".jsonl")
    rows, actual = load_records(path,development_only=True)
    check(sha,actual)
    check_isolation(rows)
    check(digest(encode([r for r in read_lines(path) if r["split"]=="validation"])),
          model["validation_sha256"])
    return rows


def build(root, model, rows, *, predictions=None, profile=PROFILE):
    if profile not in PROFILES:
        raise ValueError("Unknown feature profile")
    sha = model["input_sha256"]
    suffix = ""
    if predictions is not None:
        suffix = "-oof-"+digest(json.dumps(predictions,sort_keys=True).encode())[:16]
    directory = root/("context-"+sha[:16]+"-"+profile+suffix)
    if directory.is_symlink() or directory.resolve().parent!=root.resolve():
        raise ValueError("Invalid experiment directory")
    training = [r for r in rows if r.split=="train"]
    check(len(training),model["train_count"])
    if not directory.exists():
        recipe = {}
        raw, tags = train(training,predictions=predictions,profile=profile,recipe=recipe)
        with TemporaryDirectory(dir=root) as temp:
            stage = Path(temp)/"model"
            stage.mkdir()
            (stage/"entities.crfsuite").write_bytes(raw)
            save(stage/"metadata.json",dict(tags=tags))
            save(stage/"recipe.json", dict(recipe, input_sha256=sha))
            save(stage/"hybrid.json",dict(input_sha256=sha,crf_sha256=digest(raw),
                                          profile=profile,train=len(training)))
            stage.rename(directory)
    metadata = read(directory/"hybrid.json")
    check(metadata["input_sha256"],sha)
    check(metadata["train"],len(training))
    check(metadata["profile"],profile)
    check(metadata["crf_sha256"],digest((directory/"entities.crfsuite").read_bytes()))
    return directory


def out_of_fold(rows, model):
    from .family_folds import family_folds
    from .regularization_experiment import cached_pairs
    training = [r for r in rows if r.split=="train"]
    predictions = {}
    for i, fold in enumerate(family_folds(training),1):
        pairs = cached_pairs(local_directory()/"weak",model["input_sha256"],fold,
                             model["training"]["configuration"])
        if predictions.keys() & pairs.keys():
            raise ValueError("Duplicate held-out prediction")
        predictions.update({key:predicted for key,(_,predicted) in pairs.items()})
        print("Completed family fold",i,len(pairs),flush=True)
    check(set(predictions),{r.id for r in training})
    return predictions


def main():
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-of-fold",action="store_true")
    args = parser.parse_args()
    import torch
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        model = read(DOCS/"EVIDENCIA-AMPLIACION-CIVIL.json")["development"]
        rows = development(root,model)
        predictions = out_of_fold(rows,model) if args.out_of_fold else None
        directory = build(root,model,rows,predictions=predictions)
        print(directory.name,read(directory/"hybrid.json"))
    finally:
        lock.unlink()


if __name__=="__main__":
    main()
