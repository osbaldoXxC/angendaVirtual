"""Choose a BIO extractor using only predictions on omitted training families."""
from collections import Counter
from importlib.metadata import version
import json
from pathlib import Path
from tempfile import NamedTemporaryFile

import torch

from .auto_pipeline import check,read,save
from .context_entities import TEMPORAL, PHRASES
from .context_training import DOCS, development, train
from .crf_inference import with_crf_entities
from .family_folds import family_folds
from .owner_approval import local_directory
from .pilot import digest
from .refined_crf import train_crf
from .refusal_expansion import isolated_additions
from .regularization_experiment import cached_pairs
from .semantic_catalog import load_catalog
from .subword_turn import corrected_evidence, refusal_evidence


def score_fold(learn,valid,pairs,profile):
    if (not learn or not valid or any(r.split!="train" for r in learn) or
            any(r.split!="validation" for r in valid) or
            any({getattr(r,f) for r in learn} & {getattr(r,f) for r in valid} for f in ("id","group","text"))):
        raise ValueError("Fold overlap or invalid partition")
    check(set(pairs),{r.id for r in valid})
    if profile is None:
        raw = train_crf(learn)
        labels = ["O"]+[prefix+name for name in sorted(load_catalog()["entities"]) for prefix in ("B-","I-")]
        tags = {label:i for i,label in enumerate(labels)}
    else:
        raw,tags = train(learn,profile=profile)
    counts = Counter()
    for row in valid:
        expected,predicted = pairs[row.id]
        check(expected,row.intent)
        if expected=="OUT_OF_SCOPE":
            continue
        gold = {(e.start,e.end,e.entity_type) for e in row.spans}
        result = with_crf_entities(row.text,{"intent":predicted,"entities":[]},raw,tags,profile=profile)
        spans = {(e["start"],e["end"],e["label"]) for e in result["entities"]}
        valid_bio = result.get("entity_source")=="crf"
        counts.update(rows=1,expected=len(gold),predicted=len(spans),hits=len(gold & spans),
                      exact=int(valid_bio and spans==gold and predicted==expected),
                      invalid=int(not valid_bio and predicted!="OUT_OF_SCOPE"),
                      false_refusals=int(predicted=="OUT_OF_SCOPE"))
    return dict(counts)


def cached(root,sha,learn,valid,pairs,profile):
    code = {name:digest(Path(__file__).with_name(name+".py").read_bytes())
            for name in ("phrase_folds","context_training","context_entities","phrase_features",
                         "temporal_features","refined_crf","crf_inference","baselines","bio_alignment","tokenizers")}
    identity = dict(input_sha256=sha,train=[r.id for r in learn],valid=[r.id for r in valid],profile=profile,
                    pairs=pairs,code=code,crf=version("python-crfsuite"))
    signature = digest(json.dumps(identity,sort_keys=True).encode())
    prefix = "span-fold-"+signature[:24]+"-"
    found = list(root.glob(prefix+"*.json"))
    if found:
        if len(found)!=1 or found[0].is_symlink() or found[0].resolve().parent!=root.resolve():
            raise ValueError("Conflicting fold checkpoints")
        raw = found[0].read_bytes()
        check(found[0].name,prefix+digest(raw)[:24]+".json")
        record = json.loads(raw)
        check(record["signature"],signature)
        return record["counts"]
    counts = score_fold(learn,valid,pairs,profile)
    raw = json.dumps(dict(signature=signature,counts=counts),sort_keys=True).encode()
    with NamedTemporaryFile(dir=root,suffix=".partial",delete=False) as tmp:
        tmp.write(raw)
    Path(tmp.name).replace(root/(prefix+digest(raw)[:24]+".json"))
    return counts


def summarize(folds):
    total = Counter()
    for fold in folds:
        total.update(fold)
    if not total["rows"] or not total["expected"]:
        raise ValueError("Empty entity comparison")
    return dict(**total,frame_accuracy=total["exact"]/total["rows"],
                entity_micro_f1=2*total["hits"]/(total["expected"]+total["predicted"]))


def select(comparisons):
    base = comparisons["baseline"]["summary"]
    candidates = []
    for name,entry in comparisons.items():
        current = entry["summary"]
        for field in ("rows","expected","false_refusals"):
            check(base[field],current[field])
        if current["exact"]>=base["exact"] and current["entity_micro_f1"]>=base["entity_micro_f1"]:
            candidates.append(name)
    return max(candidates,key=lambda name:(comparisons[name]["summary"]["exact"],
                                           comparisons[name]["summary"]["entity_micro_f1"],
                                           -comparisons[name]["summary"]["invalid"],name=="baseline"))


def compare(root):
    model = refusal_evidence(DOCS)
    original = [r for r in development(root,corrected_evidence(DOCS)) if r.split=="train"]
    extended = [r for r in development(root,model) if r.split=="train"]
    check(extended[:len(original)],original)
    suffix = extended[len(original):]
    sha = model["input_sha256"]
    folds = family_folds(original)
    predictions = [cached_pairs(root,sha,(learn+isolated_additions(suffix,valid),valid),
                                model["training"]["configuration"]) for learn,valid in folds]
    comparisons = {}
    for profile in (None,TEMPORAL,PHRASES):
        scores = []
        for index,((learn,valid),pairs) in enumerate(zip(folds,predictions,strict=True),1):
            counts = cached(root,sha,learn,valid,pairs,profile)
            scores.append(counts)
            print(profile or "baseline",index,counts,flush=True)
        comparisons[profile or "baseline"] = dict(folds=scores,summary=summarize(scores))
    selected = select(comparisons)
    return dict(scope="Training folds only. Refusals excluded from entity training and scoring.",
                input_sha256=sha,classifier=model["directory"],selected=selected,comparisons=comparisons,
                activated=False,test_evaluated=False,holdout_evaluated=False)


if __name__=="__main__":
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = compare(root)
        save(DOCS/"EVIDENCIA-TRAMOS-FAMILIAS.json",report)
        print("Selected",report["selected"])
    finally:
        lock.unlink()
