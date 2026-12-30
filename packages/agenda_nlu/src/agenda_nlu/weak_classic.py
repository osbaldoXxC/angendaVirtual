"""Classic baselines on the frozen weak-label development partitions."""
from collections import Counter
from hashlib import sha256
import json
import statistics
from threadpoolctl import threadpool_limits

from .owner_approval import local_directory
from .baselines import (BioCrfBaseline, BioTrainingExample, CrfBaselineConfig, IntentBaseline,
                        IntentBaselineConfig, IntentTrainingExample)
from .bio_alignment import EntitySpan, bio_ids_to_spans, spans_to_bio_ids
from .pilot import _object
from .semantic_catalog import load_catalog
from .tokenizers import VocabularyConfig, build_from_train


_SEEDS = (101, 202, 303, 404, 505)


def _load_development(directory):
    summary = json.loads((directory / "coverage.json").read_bytes(), object_pairs_hook=_object)
    training = (directory / "training.jsonl").read_bytes()
    assignments = (directory / "partitions.json").read_bytes()
    if (sha256(training).hexdigest() != summary["training_sha256"]
            or sha256(assignments).hexdigest() != summary["assignment_sha256"]):
        raise ValueError("Unexpected weak training data or partitions")
    if summary.get("reviewed_by_human") is not False or not summary.get("source"):
        raise ValueError("Expected unreviewed weak annotation provenance")

    index = json.loads(assignments, object_pairs_hook=_object)
    group_splits, text_splits = {}, {}
    for item in index.values():
        group, split, text_sha256 = item["group"], item["split"], item["text_sha256"]
        if (split not in ("train", "validation", "test", "holdout") or not group
                or group_splits.setdefault(group, split) != split
                or text_splits.setdefault(text_sha256, split) != split):
            raise ValueError("Invalid or overlapping partitions")

    partitions = {"train": [], "validation": []}
    seen_ids = set()
    for line in training.splitlines():
        row = json.loads(line, object_pairs_hook=_object)
        row_id, split = row["id"], row["split"]
        expected = index.get(row_id)
        if (row_id in seen_ids or expected is None or split != expected["split"]
                or row["group"] != expected["group"]
                or sha256(row["text"].encode()).hexdigest() != expected["text_sha256"]
                or row.get("source") != summary["source"] or row.get("reviewed_by_human") is not False):
            raise ValueError("Weak example differs from its frozen assignment or provenance")
        seen_ids.add(row_id)
        if split in partitions:
            partitions[split].append(row)

    train, valid = partitions["train"], partitions["validation"]
    if not train or not valid:
        raise ValueError("Both training and validation examples are required")
    return train, valid, summary


def _label_counts(hits, proposed, gold):
    return {
        label: (hits[label], proposed[label], gold[label])
        for label in sorted(proposed.keys() | gold.keys())
    }


def run(directory):
    from .entity_report import summarize_label_trials

    train, valid, summary = _load_development(directory)
    dataset = [IntentTrainingExample("train", row["text"], row["intent"]) for row in train]
    expected_intents = [x["intent"] for x in valid]
    validation_texts = [x["text"] for x in valid]
    intent_support = Counter(expected_intents)
    configs = []
    with threadpool_limits(limits=1):
        for n, c in ((1, 1.0), (2, 4.0)):
            scores, trials = [], []
            for seed in _SEEDS:
                model = IntentBaseline(IntentBaselineConfig(1, n, 1, 12000, True, "l2", c, 200, "lbfgs", seed))
                model.fit_train(dataset)
                predicted = model.predict(validation_texts)
                matches = Counter(label for label, prediction in zip(expected_intents, predicted, strict=True)
                                  if label == prediction)
                scores.append(sum(matches.values()) / len(valid))
                trials.append(_label_counts(matches, Counter(predicted), intent_support))
            configs.append(dict(
                ngram_max=n, C=c, accuracy=scores,
                mean=statistics.fmean(scores), std=statistics.pstdev(scores),
                by_intent=summarize_label_trials(trials),
            ))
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
    gold, proposed, hits = Counter(), Counter(), Counter()
    invalid = 0
    for row in valid:
        text = row["text"]
        tokens = tokenizer.encode(text)
        expected = set(spans(row))
        gold.update(span.entity_type for span in expected)
        try:
            values = [catalog[label] for label in crf.predict(tokens)]
            decoded = set(bio_ids_to_spans(text,tokens,values,catalog))
        except ValueError:
            invalid += 1
            continue
        proposed.update(span.entity_type for span in decoded)
        hits.update(span.entity_type for span in decoded & expected)
    true_positive = sum(hits.values())
    predicted, support = sum(proposed.values()), sum(gold.values())
    return dict(
        training_sha256=summary["training_sha256"], assignment_sha256=summary["assignment_sha256"],
        source=summary["source"], reviewed_by_human=False, train=len(train), validation=len(valid),
        scope="Agreement with weak labels. No human evaluation or test selection.",
        seeds=list(_SEEDS), intent_tfidf_logistic=configs,
        crf=dict(
            algorithm="deterministic lbfgs", invalid_sequences=invalid,
            true_positive=true_positive, predicted=predicted, support=support,
            exact_micro_f1=2 * true_positive / (support + predicted) if support + predicted else None,
            by_entity=summarize_label_trials([_label_counts(hits, proposed, gold)]),
        ),
    )


if __name__=="__main__":
    directory = local_directory()/"weak"
    output = json.dumps(run(directory),indent=2,allow_nan=False)
    (directory/"classic.json").write_text(output,"utf8")
    print(output)
