"""Regularize intent training on isolated, refined families. Never activate a model."""
import json
from pathlib import Path
from tempfile import NamedTemporaryFile

import sklearn
import torch

from .auto_pipeline import check, read, save
from .corpus5000 import load_package
from .curation import encode
from .family_experiment import fold_predictions, summarize
from .family_folds import family_folds
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .subword_experiment import DOCS, run
from .weak_training import load_records


def cached_pairs(root, fingerprint, fold, config):
    """Keep only aggregate inputs to the comparison. Never cache texts or model outputs for serving."""
    train, valid = fold
    code = {name: digest(Path(__file__).with_name(name+".py").read_bytes())
            for name in ("regularization_experiment","subword_intents","family_experiment",
                         "compact_features","weak_training","semantic_catalog")}
    identity = dict(sha=fingerprint, config=config, code=code, torch=str(torch.__version__),
                    sklearn=sklearn.__version__, train=[r.id for r in train], valid=[r.id for r in valid])
    key = digest(json.dumps(identity,sort_keys=True).encode())
    prefix = "intent-fold-" + key[:24] + "-"
    found = list(root.glob(prefix+"*.json"))
    if found:
        if len(found)!=1 or found[0].is_symlink() or found[0].resolve().parent!=root.resolve():
            raise ValueError("Conflicting or invalid local fold checkpoint")
        content = found[0].read_bytes()
        check(found[0].name,prefix+digest(content)[:24]+".json")
        body = json.loads(content)
        check(body["identity"],key)
        predictions = body["predictions"]
    else:
        scores, _ = fold_predictions([fold],config)
        check(set(scores),{r.id for r in valid})
        predictions = [scores[r.id]["intent"] for r in valid]
        content = json.dumps(dict(identity=key,predictions=predictions),sort_keys=True).encode()
        path = root/(prefix+digest(content)[:24]+".json")
        with NamedTemporaryFile(dir=root,suffix=".partial",delete=False) as stream:
            stream.write(content)
        Path(stream.name).replace(path)
    if (not isinstance(predictions,list) or len(predictions)!=len(valid) or
            not set(predictions) <= {r.intent for r in train}):
        raise ValueError("Invalid fold labels")
    return {r.id:(r.intent,prediction) for r,prediction in zip(valid,predictions,strict=True)}


def choose(results):
    """Keep the baseline unless both kinds of refusal errors are non-increasing."""
    base = results[0]
    eligible = [trial for trial in results if
                trial["all"]["macro_f1"] >= base["all"]["macro_f1"] and
                all(trial[part][key] <= base[part][key]
                    for key in ("missed_refusals","false_refusals") for part in ("package","all")) and
                trial["package"]["correct"] >= base["package"]["correct"]]
    return max(eligible,key=lambda r: (r["all"]["macro_f1"],r["package"]["correct"],
                                       -r["package"]["missed_refusals"],-r["package"]["false_refusals"]))


def compare(root):
    base = read(DOCS/"EVIDENCIA-REFINAMIENTO-BIO.json")["development"]
    sha = base["input_sha256"]
    if len(sha)!=64 or any(c not in "0123456789abcdef" for c in sha):
        raise ValueError("Invalid development identity")
    path = root/("development-"+sha[:16]+".jsonl")
    rows, actual = load_records(path,development_only=True)
    check(actual,sha)
    check(digest(encode([r for r in read_lines(path) if r["split"]=="validation"])),base["validation_sha256"])
    training = [r for r in rows if r.split=="train"]
    candidates, _ = load_package()
    originals = [r for r in training if r.id in candidates]
    check(len(originals),939)
    folds = family_folds(training)
    ids = [[r.id for r in valid] for _,valid in folds]
    check(sorted(i for part in ids for i in part),sorted(r.id for r in training))
    results = []
    for probability, weight in ((0.,1.),(.25,1.),(.5,1.),(.25,2.),(.5,2.)):
        config = dict(base["training"]["configuration"], feature_dropout=probability, refusal_weight=weight)
        by_id = {}
        for number, fold in enumerate(folds,1):
            by_id.update(cached_pairs(root,sha,fold,config))
            print("fold", probability,weight,number,flush=True)
        check(set(by_id),{r.id for r in training})
        package_pairs = [by_id[r.id] for r in originals]
        package = dict(samples=len(originals),correct=sum(y==p for y,p in package_pairs),
                       missed_refusals=sum(y=="OUT_OF_SCOPE" and y!=p for y,p in package_pairs),
                       false_refusals=sum(p=="OUT_OF_SCOPE" and y!=p for y,p in package_pairs))
        metrics = summarize(by_id.values())
        results.append(dict(configuration=config,all=metrics,package=package))
        print(probability,weight,metrics["macro_f1"],package,flush=True)
    selected = choose(results)
    final = base
    if selected is not results[0]:
        final = run(root,read(DOCS/"EVIDENCIA-CORRECCION-ORIGINALES.json"),
                    fit_options=selected["configuration"],intent_source=sha,refined_entities=True)
    return dict(scope="Grouped development only. Package labels are automatic. No runtime scope guard in folds.",
                folds_sha256=digest(json.dumps(ids).encode()),fold_sizes=list(map(len,ids)),
                comparisons=results,selected=selected["configuration"],development=final)


def main():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = compare(root)
        save(DOCS/"EVIDENCIA-REGULARIZACION.json",report)
        print(report["selected"],report["development"]["validation_frames"])
    finally:
        lock.unlink()


if __name__=="__main__":
    main()
