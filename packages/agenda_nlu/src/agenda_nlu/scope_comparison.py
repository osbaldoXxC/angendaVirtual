"""Compare refusal ranking on omitted training families. No serving threshold."""
from collections import Counter
import json
import math
import re

import torch
from sklearn.metrics import average_precision_score, roc_auc_score
from torch.nn import functional as F

from .auto_pipeline import check, read, save
from .context_training import DOCS, development
from .family_folds import family_folds
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .refusal_expansion import isolated_additions
from .semantic_catalog import load_catalog
from .subword_intents import features, matrix
from .subword_turn import corrected_evidence, refusal_evidence
from .weak_augmentation_experiment import check_isolation

OUT = "OUT_OF_SCOPE"
CONFIG = dict(seed=505,epochs=16,profile="prefix",dropout=.25,lr=.025)


def scores_from_training(root,calibration,training):
    sha = calibration["scores_sha256"]
    if not re.fullmatch(r"[0-9a-f]{64}",sha):
        raise ValueError("Invalid review score fingerprint")
    path = root/("family-scores-"+sha[:16]+".jsonl")
    if path.is_symlink() or path.resolve().parent!=root.resolve():
        raise ValueError("Invalid review score location")
    check(digest(path.read_bytes()),sha)
    inputs = list(read_lines(path))
    by_id = {row["id"]:row for row in inputs}
    check(len(by_id),len(inputs))
    check(set(by_id),{r.id for r in training})
    labels = load_catalog()["intents"]
    for row in inputs:
        if row["intent"] not in labels or not 0<=row["margin"]<=row["confidence"]<=1:
            raise ValueError("Invalid family score")
    return by_id


def fit_detector(training,omitted):
    """The binary model and centroid distances share train-only TF-IDF features."""
    if (not training or not omitted or any(row.split!="train" for row in training) or
            any(row.split!="validation" for row in omitted) or
            any(r.intent==OUT and r.spans for r in [*training,*omitted])):
        raise ValueError("Only omitted training families and slot-free refusals are supported")
    check_isolation([*training,*omitted])
    target = torch.tensor([float(row.intent==OUT) for row in training])
    if not 0<target.sum()<len(target):
        raise ValueError("Both classes are required")
    vectors = features(training,CONFIG["profile"])
    train = F.normalize(matrix(vectors,[r.text for r in training]))
    valid = F.normalize(matrix(vectors,[r.text for r in omitted]))
    # Each family contributes equal mass regardless of the number of paraphrases.
    counts = Counter(row.group for row in training)
    weights = torch.tensor([1/counts[r.group] for r in training])
    centers = []
    for name in sorted({r.intent for r in training}-{OUT}):
        mask = torch.tensor([r.intent==name for r in training])
        centers.append((weights[mask] @ train[mask]))
    similarity = valid @ F.normalize(torch.stack(centers)).T
    distance = (1-similarity.amax(1)).clamp(0,1)
    layer = fit_binary(train,target,weights)
    with torch.inference_mode():
        rejection = layer(valid).flatten().sigmoid()
    return rejection.tolist(),distance.tolist()


def fit_binary(train,target,weights):
    if (train.ndim!=2 or not len(train) or not train.shape[1] or target.shape!=(len(train),) or
            weights.shape!=target.shape or not torch.isfinite(train).all() or
            set(target.tolist())!={0.,1.} or not torch.isfinite(weights).all() or weights.min()<=0):
        raise ValueError("Invalid binary scope training data")
    weights = weights.clone()
    for value in (0,1):
        mask = target==value
        weights[mask] = weights[mask]/weights[mask].sum()*.5
    with torch.random.fork_rng(devices=[]):
        torch.random.default_generator.manual_seed(CONFIG["seed"])
        layer = torch.nn.Linear(train.shape[1],1)
        optimizer = torch.optim.AdamW(layer.parameters(),lr=CONFIG["lr"])
        for _ in range(CONFIG["epochs"]):
            for index in torch.randperm(len(train)).split(64):
                optimizer.zero_grad(set_to_none=True)
                logits = layer(F.dropout(train[index],p=CONFIG["dropout"])).flatten()
                loss = F.binary_cross_entropy_with_logits(logits,target[index],reduction="none")
                loss = len(train)*(loss*weights[index]).mean()
                if not torch.isfinite(loss):
                    raise ValueError("Non-finite detector loss")
                loss.backward()
                optimizer.step()
    return layer.eval()


def compare_ranking(records,key):
    """Report threshold-free ranking and descriptive risk at fixed review budgets."""
    values = [r[key] for r in records]
    truth = [r["refusal"] for r in records]
    if set(truth)!={True,False} or any(not math.isfinite(v) or not 0<=v<=1 for v in values):
        raise ValueError("Expected finite rejection scores and both classes")
    ordered = sorted(records,key=lambda r:-r[key])
    curve = []
    for percent in (1,5,10,20):
        budget = len(ordered)*percent//100
        # Never split identical scores arbitrarily at a review boundary.
        while 0<budget<len(ordered) and ordered[budget-1][key]==ordered[budget][key]:
            budget-=1
        caught = sum(r["refusal"] for r in ordered[:budget])
        remaining = ordered[budget:]
        curve.append(dict(budget_percent=percent,selected=budget,detected=caught,
                          missed=sum(truth)-caught,in_scope_selected=budget-caught,
                          precision=caught/budget if budget else None,recall=caught/sum(truth),
                          coverage=len(remaining)/len(records),
                          intent_error=sum(not r["correct"] for r in remaining)/len(remaining)))
    return dict(auroc=float(roc_auc_score(truth,values)),
                average_precision=float(average_precision_score(truth,values)),review=curve)


def run(root):
    base,expanded = corrected_evidence(DOCS),refusal_evidence(DOCS)
    calibration = read(DOCS/"EVIDENCIA-CALIBRACION-FAMILIAS.json")
    check(calibration["input_sha256"],expanded["input_sha256"])
    check(calibration["original_sha256"],base["input_sha256"])
    check(calibration["configuration"],expanded["training"]["configuration"])
    check(calibration["classifier"],expanded["directory"])
    if any(calibration[k] is not False for k in ("activated","test_evaluated","holdout_evaluated")):
        raise ValueError("Not an isolated development run")
    train = [r for r in development(root,base) if r.split=="train"]
    more = [r for r in development(root,expanded) if r.split=="train"]
    check(more[:len(train)],train)
    scores = scores_from_training(root,calibration,train)
    folds = family_folds(train)
    ordered = [r.id for _,valid in folds for r in valid]
    check(sorted(ordered),sorted(scores))
    check(digest(json.dumps(ordered).encode()),calibration["omitted_sha256"])
    records = []
    for i,(learn,valid) in enumerate(folds):
        augmented = learn+isolated_additions(more[len(train):],valid)
        check(dict(training=len(augmented),omitted=len(valid)),calibration["folds"][i])
        binary,distance = fit_detector(augmented,valid)
        for row,prob,dist in zip(valid,binary,distance,strict=True):
            guess = scores[row.id]
            outside = guess["intent"]==OUT
            confidence = guess["confidence"]
            records.append(dict(refusal=row.intent==OUT,correct=guess["intent"]==row.intent,
                                refused=outside,binary=prob,distance=dist,uncertainty=1-confidence,
                                # Every explicit rejection ranks before uncertain known intents.
                                class_and_confidence=(1+confidence if outside else 1-confidence)/2))
        print("Omitted family fold",i+1,len(valid),flush=True)
    results = {name:compare_ranking(records,name)
               for name in ("class_and_confidence","uncertainty","distance","binary")}
    return dict(scope="Internal development families only. Review budgets are descriptive, not decision thresholds.",
                configuration=CONFIG,input_sha256=expanded["input_sha256"],scores_sha256=calibration["scores_sha256"],
                rows=len(records),refusals=sum(r["refusal"] for r in records),
                classifier_misses=sum(r["refusal"] and not r["refused"] for r in records),
                classifier_false_rejections=sum(not r["refusal"] and r["refused"] for r in records),
                comparisons=results,threshold=None,activated=False,test_evaluated=False,holdout_evaluated=False)


if __name__=="__main__":
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = run(root)
        save(DOCS/"EVIDENCIA-DETECCION-AJENAS.json",report)
        for key,entry in report["comparisons"].items():
            print(key,entry["auroc"],entry["average_precision"],entry["review"][1])
    finally:
        lock.unlink()
