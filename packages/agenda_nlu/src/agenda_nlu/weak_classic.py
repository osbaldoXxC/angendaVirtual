"""Classic baselines on the frozen weak-label development partitions."""
from hashlib import sha256
import json
import statistics
from threadpoolctl import threadpool_limits

from .owner_approval import local_directory
from .baselines import (BioCrfBaseline, BioTrainingExample, CrfBaselineConfig, IntentBaseline,
                        IntentBaselineConfig, IntentTrainingExample)
from .bio_alignment import EntitySpan, bio_ids_to_spans, spans_to_bio_ids
from .pilot import read_lines
from .semantic_catalog import load_catalog
from .tokenizers import VocabularyConfig, build_from_train


def run(directory):
    path = directory/"training.jsonl"
    summary = json.loads((directory/"coverage.json").read_text("utf8"))
    fingerprint = sha256(path.read_bytes()).hexdigest()
    if fingerprint != summary["training_sha256"]:
        raise ValueError("Unexpected weak training data")
    rows = [x for x in read_lines(path) if x["split"] in ("train","validation")]
    train = [x for x in rows if x["split"]=="train"]
    valid = [x for x in rows if x["split"]=="validation"]
    for key in ("id","text","group"):
        if {x[key] for x in train} & {x[key] for x in valid}:
            raise ValueError("Invalid split")
    dataset = [IntentTrainingExample("train",x["text"],x["intent"]) for x in train]
    configs = []
    with threadpool_limits(limits=1):
        for n, c in ((1,1.),(2,4.)):
            scores = []
            for seed in (101,202,303,404,505):
                model = IntentBaseline(IntentBaselineConfig(1,n,1,12000,True,"l2",c,200,"lbfgs",seed))
                model.fit_train(dataset)
                predicted = model.predict([x["text"] for x in valid])
                scores.append(sum(x["intent"]==p for x,p in zip(valid,predicted,strict=True))/len(valid))
            configs.append(dict(ngram_max=n,C=c,accuracy=scores,mean=statistics.fmean(scores),
                                std=statistics.pstdev(scores)))
    tokenizer = build_from_train((x["text"] for x in train if x["intent"]!="OUT_OF_SCOPE"),
                                 VocabularyConfig("word","<pad>","<unk>",(),1,12000))
    labels = ["O"]+[p+name for name in sorted(load_catalog()["entities"]) for p in ("B-","I-")]
    catalog = {v:i for i,v in enumerate(labels)}
    def spans(row):
        return tuple(EntitySpan(v["start"],v["end"],v["label"]) for v in row["entities"])
    instances=[]
    for row in train:
        if row["intent"]=="OUT_OF_SCOPE":
            continue
        text = row["text"]
        tokens = tokenizer.encode(text)
        ids = spans_to_bio_ids(text,tokens,spans(row),catalog)
        instances.append(BioTrainingExample("train",text,tokens,tuple(labels[i] for i in ids)))
    crf = BioCrfBaseline(CrfBaselineConfig(1,2,3,.1,.1,40,True),frozenset(labels))
    crf.fit_train(instances)
    gold = proposed = hits = invalid = 0
    for row in valid:
        text = row["text"]
        tokens = tokenizer.encode(text)
        expected = set(spans(row))
        gold += len(expected)
        try:
            values = [catalog[label] for label in crf.predict(tokens)]
            decoded = set(bio_ids_to_spans(text,tokens,values,catalog))
        except ValueError:
            invalid += 1
            continue
        proposed += len(decoded)
        hits += len(decoded & expected)
    return dict(training_sha256=fingerprint, train=len(train), validation=len(valid),
                scope="Agreement with weak labels. No human evaluation or test selection.",
                seeds=[101,202,303,404,505],intent_tfidf_logistic=configs,
                crf=dict(algorithm="deterministic lbfgs", invalid_sequences=invalid,
                         true_positive=hits, predicted=proposed, support=gold,
                         exact_micro_f1=2*hits/(gold+proposed) if gold+proposed else None))


if __name__=="__main__":
    directory = local_directory()/"weak"
    output = json.dumps(run(directory),indent=2,allow_nan=False)
    (directory/"classic.json").write_text(output,"utf8")
    print(output)
