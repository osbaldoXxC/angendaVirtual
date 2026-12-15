"""Train on additional refusal-only families and score the original, fixed folds."""
from collections import defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

import torch

from .auto_pipeline import check, read, save
from .context_training import DOCS, development
from .corpus5000 import load_package
from .curation import encode, save_version
from .family_folds import family_folds
from .fit_policy import entity_name, POLICY
from .intent_probe import PROBES, key
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .quoted_diagnostics import cases, measure
from .refusal_families import audit
from .refusal_templates import generate
from .regularization_experiment import cached_pairs
from .rejection_probe import CASES
from .subword_experiment import run
from .subword_turn import corrected_evidence, load_predictor
from .weak_augmentation_experiment import check_isolation
from .weak_training import load_records


def isolated_additions(extra,validation):
    """Drop the whole generated family for normalized, prefix or close lexical overlap."""
    groups = defaultdict(list)
    for row in extra:
        if row.intent!="OUT_OF_SCOPE" or row.spans or row.split!="train":
            raise ValueError("Only slot-free train refusals may be added")
        groups[row.group].append(row)
    blocked = {r.group for r in validation}
    protected = [key(r.text).split() for r in validation]
    prefixes = {tuple(t[:3]) for t in protected if len(t)>=3}
    words = [set(t) for t in protected]
    for group,rows in groups.items():
        for row in rows:
            tokens = key(row.text).split()
            vocab = set(tokens)
            if tuple(tokens[:3]) in prefixes or any(
                    4*len(vocab & other)>=3*len(vocab | other) for other in words):
                blocked.add(group)
                break
    return [r for r in extra if r.group not in blocked]


def reuse_entities(root,base,rows,original,sha):
    """Bind the unchanged CRF only after comparing the full sequences it saw."""
    def entities(items):
        return [r for r in items if r.split=="train" and r.intent!="OUT_OF_SCOPE"]
    check(entities(rows),entities(original))
    check(base["crf_directory"],entity_name(base["input_sha256"]))
    source = root/base["crf_directory"]
    target = root/entity_name(sha)
    if any(p.is_symlink() or p.resolve().parent!=root.resolve() for p in (source,target)):
        raise ValueError("Unsafe entity artifact location")
    prior = read(source/"hybrid.json")
    check(prior["training_policy"],POLICY)
    check(prior["train"],len(entities(rows)))
    check(prior["input_sha256"],base["input_sha256"])
    check(prior["crf_sha256"],base["crf_sha256"])
    raw = (source/"entities.crfsuite").read_bytes()
    check(digest(raw),base["crf_sha256"])
    metadata = dict(prior,input_sha256=sha,reused_from=base["input_sha256"])
    if not target.exists():
        with TemporaryDirectory(dir=root) as tmp:
            stage = Path(tmp)/"entities"
            stage.mkdir()
            (stage/"entities.crfsuite").write_bytes(raw)
            save(stage/"hybrid.json",metadata)
            save(stage/"metadata.json",read(source/"metadata.json"))
            stage.rename(target)
    check(read(target/"hybrid.json"),metadata)
    check(digest((target/"entities.crfsuite").read_bytes()),base["crf_sha256"])


def experiment(root):
    base = corrected_evidence(DOCS)
    original = development(root,base)
    source = list(read_lines(root/("development-"+base["input_sha256"][:16]+".jsonl")))
    package,_ = load_package()
    guards = [*source,*package.values(),*cases(),*(dict(text=t) for t in CASES),
              *(dict(text=t) for group in PROBES.values() for t in group)]
    extra = generate(guards)
    if not extra:
        raise ValueError("No independent families")
    data = save_version(root,"development",encode(source+extra))
    rows,sha = load_records(root/data["file"],development_only=True)
    check(data["sha256"],sha)
    check_isolation(rows)
    new = rows[len(original):]
    check(rows[:len(original)],original)
    check(isolated_additions(new,[r for r in original if r.split=="validation"]),new)
    reuse_entities(root,base,rows,original,sha)
    config = base["training"]["configuration"]
    train = [r for r in original if r.split=="train"]
    added,results = [],{}
    for index,(learn,valid) in enumerate(family_folds(train),1):
        protected = isolated_additions(new,valid)
        added.append(len(protected))
        predictions = cached_pairs(root,sha,(learn+protected,valid),config)
        check(set(results).intersection(predictions),set())
        results.update({k:p for k,(_,p) in predictions.items()})
        print("Fold",index,"new refusals",added[-1],"evaluated",len(valid),flush=True)
    safety = audit(train,results)
    print("Missed refusals",safety["classifier"]["false_acceptance_oos"],flush=True)
    trial = run(root,read(DOCS/"EVIDENCIA-CORRECCION-ORIGINALES.json"),
                fit_options=config,intent_source=sha,refined_entities=True)
    directory,infer = load_predictor(root,trial,int8=True)
    check(trial["crf_sha256"],base["crf_sha256"])
    return dict(scope="Adaptive synthetic training. Held-out training families and weak validation only.",
                added=len(new),families=len({r.group for r in new}),added_by_fold=added,
                original_input_sha256=base["input_sha256"],safety=safety,
                titles=measure(cases(),directory,infer),development=trial)


if __name__=="__main__":
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = experiment(root)
        save(DOCS/"EVIDENCIA-AMPLIACION-RECHAZO.json",report)
        print(report["development"]["validation_frames"])
    finally:
        lock.unlink()
