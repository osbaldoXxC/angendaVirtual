"""Measure the fixed baseline against selective owner decisions only. No tuning."""
from collections import Counter
import json

from .active_learning import read_state, select
from .pilot import digest
from .weak_labels import CRITICAL


def measure(examples, predict):
    """Score isolated single actions. Account for every other item explicitly."""
    counts = Counter()
    exclusions = Counter()
    for text, item in examples:
        if item.get("reviewed_by_human") is not True or item.get("split") != "holdout":
            raise ValueError("Expected signed holdout decisions")
        if item.get("split_required") or len(item["intents"]) != 1:
            exclusions["sequence"] += 1
            continue
        if item["context"]["mode"] != "standalone":
            exclusions["context"] += 1
            continue
        if {"ambiguous","negative","correction"} & set(item["flags"]):
            exclusions["special"] += 1
            continue
        truth = item["intents"][0]
        predicted = predict(text)
        if predicted.get("status") != "experimental_candidate":
            raise ValueError("Unusable baseline prediction")
        guess = predicted["intent"]
        counts["scored"] += 1
        counts["intent_correct"] += int(guess == truth)
        counts["critical_support"] += int(truth in CRITICAL)
        counts["critical_misses"] += int(truth in CRITICAL and guess != truth)
        counts["critical_false_predictions"] += int(guess in CRITICAL and guess != truth)
        def spans(entities):
            return {(e["start"],e["end"],e["label"]) for e in entities}
        expected, found = spans(item["entities"]), spans(predicted["entities"])
        counts["entity_hits"] += len(expected & found)
        counts["entity_missed"] += len(expected - found)
        counts["entity_extra"] += len(found - expected)
    denom = 2*counts["entity_hits"] + counts["entity_missed"] + counts["entity_extra"]
    return dict(counts=dict(counts), excluded=dict(exclusions),
                accuracy=counts["intent_correct"]/counts["scored"] if counts["scored"] else None,
                exact_entity_f1=2*counts["entity_hits"]/denom if denom else None)


def evaluate(directory, accepted, *, baseline=None):
    """Caller has verified signatures. Never accept a user-chosen checkpoint or split."""
    rows, index, weak = read_state(directory)
    _, blind = select(rows, index, weak, {})
    decisions = {k:v for k,v in accepted.items() if v["split"]=="holdout"}
    if not decisions.keys() <= set(blind):
        raise ValueError("Outside the fixed blind sample")
    if not decisions:
        return dict(status="pending", signed=0, sample=len(blind))
    baseline = baseline or directory
    manifest = json.loads((baseline/"artifacts.json").read_text("utf8"))
    identity = {}
    for name in ("metadata.json","tensors.npz"):
        identity[name] = digest((baseline/name).read_bytes())
        if identity[name] != manifest[name]:
            raise ValueError("Baseline changed")
    identity["partition"] = digest((directory/"partitions.json").read_bytes())
    identity["decisions"] = {k:v["approval_sha256"] for k,v in decisions.items()}
    token = digest(json.dumps(identity,sort_keys=True).encode())
    target = directory/f"blind-v1-{token}.json"
    if target.exists():
        result = json.loads(target.read_text("utf8"))
        if result["identity"] != identity:
            raise ValueError("Mismatched evaluation")
        return result
    from .weak_training import infer_text
    result = measure(((rows[k]["text"], decisions[k]) for k in blind if k in decisions),
                     lambda text: infer_text(baseline, text))
    result.update(identity=identity, signed=len(decisions), sample=len(blind),
                  status="complete" if len(blind)==len(decisions) else "partial",
                  scope="Selective blind baseline only. Do not fit, calibrate or promote from these results.")
    with target.open("x",encoding="utf8") as stream:
        json.dump(result,stream,indent=2,allow_nan=False)
    return result
