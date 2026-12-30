"""Account for span differences against unchanged weak validation without storing text."""
from collections import Counter, defaultdict
from pathlib import Path

from .auto_pipeline import check, read, save
from .curation import encode
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .subword_turn import load_predictor


def compare_spans(reference, prediction):
    left, right = set(reference), set(prediction)
    if left == right:
        return "exact"
    if left < right:
        return "additional_only"
    if right < left:
        return "missing_only"
    missing, extra = left-right, right-left
    if any(a == x and b == y for a,b,_ in missing for x,y,_ in extra):
        return "different_label"
    if any(a < y and x < b and label == other for a,b,label in missing for x,y,other in extra):
        return "different_boundaries"
    return "mixed"


def analyze(root, model):
    directory, predict = load_predictor(root, model, int8=True)
    sha = model["input_sha256"]
    source = root / ("development-"+sha[:16]+".jsonl")
    check(digest(source.read_bytes()), sha)
    validation = [r for r in read_lines(source) if r["split"]=="validation"]
    check(digest(encode(validation)), model["validation_sha256"])
    counts, added, missing = Counter(), Counter(), Counter()
    per_intent = defaultdict(Counter)
    for row in validation:
        result = predict(directory,row["text"])
        reference = {(e["start"],e["end"],e["label"]) for e in row["entities"]}
        predicted = {(e["start"],e["end"],e["label"]) for e in result["entities"]}
        missing.update(label for _,_,label in reference-predicted)
        added.update(label for _,_,label in predicted-reference)
        category = compare_spans(reference,predicted)
        if result["intent"]!="OUT_OF_SCOPE" and result.get("entity_source")!="crf":
            category = "invalid_bio_abstention"
        counts[category] += 1
        per_intent[row["intent"]][category] += 1
    check(counts["exact"], model["validation_frames"]["exact_entities"])
    check(counts["invalid_bio_abstention"],model["validation_frames"].get("invalid_bio_predictions",0))
    return dict(version=directory.name, rows=len(validation), counts=counts, per_intent=per_intent,
                additional_spans=added, missing_spans=missing)


def main():
    docs = Path(__file__).resolve().parents[4]/"docs/ml"
    root = local_directory()/"weak"
    prior = read(docs/"EVIDENCIA-AMPLIACION-POR-FAMILIAS.json")["development"]
    new = read(docs/"EVIDENCIA-REFINAMIENTO-BIO.json")["development"]
    check(prior["validation_sha256"], new["validation_sha256"])
    report = dict(validation_sha256=prior["validation_sha256"],
                  scope="Differences relative to weak labels only. No adjudication, reannotation or activation.",
                  before=analyze(root,prior), refined=analyze(root,new))
    save(docs/"EVIDENCIA-DIFERENCIAS-BIO.json",report)
    print(report["before"]["counts"],report["refined"]["counts"])


if __name__=="__main__":
    main()
