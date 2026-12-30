"""Fit confidence for selective review on out-of-family predictions from training."""
import argparse
from dataclasses import replace
import json

import torch
from torch.nn import functional as F

from .auto_pipeline import check, read, save
from .context_training import DOCS, development
from .curation import encode, save_version
from .family_folds import family_folds
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .refusal_expansion import isolated_additions
from .refusal_families import audit
from .subword_intents import TEMPERATURES, SubwordIntentModel, fit
from .subword_turn import corrected_evidence, load_predictor, refusal_evidence


def metrics(logits, labels, temperature):
    if (temperature not in TEMPERATURES or logits.ndim!=2 or logits.shape[1]<2 or
            not len(logits) or labels.shape!=(len(logits),) or not torch.isfinite(logits).all()
            or labels.dtype!=torch.long or labels.min()<0 or labels.max()>=logits.shape[1]):
        raise ValueError("Invalid calibration input")
    scaled = logits.double()/temperature
    probabilities = scaled.softmax(1)
    confidence, predicted = probabilities.max(dim=1)
    correct = predicted==labels
    brier = (probabilities-F.one_hot(labels,logits.shape[1])).square().sum(1).mean()
    bins = (confidence*10).long().clamp(max=9)
    error = sum((confidence[bins==i]-correct[bins==i].double()).sum().abs() for i in range(10))
    return dict(rows=len(labels),correct=int(correct.sum()),temperature=temperature,
                nll=float(F.cross_entropy(scaled,labels)),brier=float(brier),
                ece_10=float(error/len(labels)),mean_confidence=float(confidence.mean()))


def review_scores(training, held, names, logits):
    if (not training or len(held)!=len(training) or len(set(names))!=len(names)
            or any(r.split!="train" for r in training) or any(r.split!="validation" for r in held)
            or len({r.id for r in training})!=len(training) or len({r.id for r in held})!=len(held)
            or logits.shape!=(len(training),len(names))):
        raise ValueError("Expected train rows and one isolated prediction per row")
    original = {r.id:r for r in training}
    for row in held:
        check(original.get(row.id), replace(row,split="train"))
    labels = torch.tensor([names.index(row.intent) for row in held])
    trials = [metrics(logits,labels,t) for t in TEMPERATURES]
    chosen = min(trials,key=lambda trial:(trial["nll"],trial["brier"],abs(1-trial["temperature"])))
    probabilities = (logits.double()/chosen["temperature"]).softmax(1)
    top = probabilities.topk(2,dim=1).values.tolist()
    winners = logits.argmax(1).tolist()
    scores = {row.id:dict(intent=names[index],confidence=first,margin=first-second)
              for row,index,(first,second) in zip(held,winners,top,strict=True)}
    return scores, chosen["temperature"], trials


def run(root, *, review=False):
    base = corrected_evidence(DOCS)
    model = refusal_evidence(DOCS)
    training = [r for r in development(root,base) if r.split=="train"]
    data = development(root,model)
    extended = [r for r in data if r.split=="train"]
    check(extended[:len(training)],training)
    extra = extended[len(training):]
    config = model["training"]["configuration"]
    held, logits, sizes = [],[],[]
    names = None
    for i,(learn,valid) in enumerate(family_folds(training),1):
        augmented = learn+isolated_additions(extra,valid)
        head,_ = fit(augmented,valid,out_of_fold=True,**config)
        if names is None:
            names = head.names
        check(head.names,names)
        check(head.temperature,1.)
        with torch.no_grad():
            logits.append(head.logits([r.text for r in valid]))
        held.extend(valid)
        sizes.append(dict(training=len(augmented),omitted=len(valid)))
        print("PyTorch fold",i,sizes[-1],flush=True)
    scores,temperature,trials = review_scores(training,held,names,torch.cat(logits))
    safety = audit(training,{key:item["intent"] for key,item in scores.items()})
    check(safety["classifier"],read(DOCS/"EVIDENCIA-AMPLIACION-RECHAZO.json")["safety"]["classifier"])
    # Compare only after the training-only temperature and review scores are fixed.
    directory,_ = load_predictor(root,model)
    final = SubwordIntentModel.load(directory)
    check(final.names,names)
    valid = [r for r in data if r.split=="validation"]
    with torch.no_grad():
        raw = final.logits([r.text for r in valid])*final.temperature
    labels = torch.tensor([names.index(r.intent) for r in valid])
    diagnostics = {key:metrics(raw,labels,t) for key,t in
                   (("raw",1.),("previous",final.temperature),("training_folds",temperature))}
    for entry in diagnostics.values():
        check(entry["correct"],model["validation_frames"]["intent_correct"])
    stored = save_version(root,"family-scores",encode([dict(id=k,**scores[k]) for k in sorted(scores)]))
    if review:
        from .family_review import prepare_form
        path = root/("development-"+base["input_sha256"][:16]+".jsonl")
        check(digest(path.read_bytes()),base["input_sha256"])
        print(prepare_form(root,[r for r in read_lines(path) if r["split"]=="train"],scores))
    return dict(scope="Train-family temperature for selective ranking only. No permission or operational threshold.",
                input_sha256=model["input_sha256"],original_sha256=base["input_sha256"],
                classifier=model["directory"],configuration=config,folds=sizes,
                omitted_sha256=digest(json.dumps([r.id for r in held]).encode()),
                calibration_trials=trials,temperature=temperature,scores_sha256=stored["sha256"],
                validation_sha256=model["validation_sha256"],weak_validation=diagnostics,
                activated=False,test_evaluated=False,holdout_evaluated=False)


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--review",action="store_true",help="Prepare a private selective-review form")
    args = parser.parse_args()
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = run(root,review=args.review)
        save(DOCS/"EVIDENCIA-CALIBRACION-FAMILIAS.json",report)
        print(report["weak_validation"])
    finally:
        lock.unlink()
