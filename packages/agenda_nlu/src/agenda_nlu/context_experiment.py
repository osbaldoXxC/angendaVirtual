"""Evaluate alternative CRFs on identical INT8 predictions and unmodified spans."""
from collections import Counter

import torch

from .auto_pipeline import check, read, save
from .context_entities import PROFILE
from .context_training import DOCS, build, development, out_of_fold
from .corpus5000 import load_package
from .curation import encode
from .entity_differences import compare_spans
from .frame_probes import probes
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .subword_turn import load_predictor
from .validation_hybrid import score


def evaluate(rows, predict, *, sources=("crf",)):
    pairs, intents = [], []
    counts, missing, additions = Counter(), Counter(), Counter()
    empty_invalid = joint_invalid = 0
    for row in rows:
        result = predict(row["text"])
        intent = result["intent"]
        intents.append(intent)
        correct = intent==row["intent"]
        gold = {(e["start"],e["end"],e["label"]) for e in row["entities"]}
        spans = set()
        for e in result["entities"]:
            start, end = e["start"], e["end"]
            if (not 0<=start<end<=len(row["text"]) or row["text"][start:end]!=e["text"]
                    or intent=="OUT_OF_SCOPE"):
                raise ValueError("Invalid literal prediction")
            spans.add((start,end,e["label"]))
        if intent!="OUT_OF_SCOPE" and result.get("entity_source") not in sources:
            if spans:
                raise ValueError("Cannot mix abstention and extraction")
            counts["invalid_bio_abstention"] += 1
            if not gold:
                empty_invalid += 1
                joint_invalid += int(correct)
        else:
            counts[compare_spans(gold,spans)] += 1
        missing.update(sorted(label for _, _, label in gold - spans))
        additions.update(sorted(label for _, _, label in spans - gold))
        pairs.append((correct,gold,spans))
    metrics = score(pairs)
    metrics["exact_frames"] -= joint_invalid
    metrics["exact_entities"] -= empty_invalid
    metrics["frame_accuracy"] = metrics["exact_frames"]/len(rows)
    check(metrics["exact_entities"],counts["exact"])
    return intents,dict(rows=len(rows),metrics=metrics,counts=counts,additional=additions,missing=missing)


def compare(root, *, quoted=False):
    source = "EVIDENCIA-ROLES-CITADOS.json" if quoted else "EVIDENCIA-AMPLIACION-CIVIL.json"
    experiment = read(DOCS/source)
    base = experiment["development"]
    rows = development(root,base)
    all_rows = list(read_lines(root/("development-"+base["input_sha256"][:16]+".jsonl")))
    candidates,_ = load_package()
    samples = dict(validation=[r for r in all_rows if r["split"]=="validation"],
                   synthetic=probes([*all_rows,*candidates.values()]))
    if quoted:
        check(digest(encode(samples["synthetic"])), read(DOCS/"EVIDENCIA-TITULOS-LITERALES.json")["synthetic_sha256"])
        check(base["validation_sha256"],read(DOCS/"EVIDENCIA-AMPLIACION-CIVIL.json")["development"]["validation_sha256"])
    predictions = out_of_fold(rows,base)
    reference, results = {}, {}
    for variant, contexts in (("baseline",None),("automatic",None),("held_out_families",predictions)):
        model = base
        if variant!="baseline":
            entity_dir = build(root,base,rows,predictions=contexts)
            metadata = read(entity_dir/"hybrid.json")
            model = dict(base,crf_directory=entity_dir.name,crf_sha256=metadata["crf_sha256"],crf_profile=PROFILE)
        directory, infer = load_predictor(root,model,int8=True)
        result = {key:model[key] for key in ("crf_directory","crf_sha256")}
        if variant!="baseline":
            result["crf_profile"] = PROFILE
        for split, data in samples.items():
            intents, summary = evaluate(data,lambda text:infer(directory,text))
            check(intents,reference.setdefault(split,intents))
            if variant=="baseline" and split=="validation":
                check(summary["metrics"],base["validation_frames"])
            result[split] = summary
        results[variant] = result
    return dict(scope="Weak validation and synthetic development diagnostics only.",
                input_sha256=base["input_sha256"], classifier=base["directory"],
                validation_sha256=base["validation_sha256"],synthetic_sha256=digest(encode(samples["synthetic"])),
                training_context_predictions=len(predictions),comparisons=results,
                activated=False,test_evaluated=False,holdout_evaluated=False)


def main():
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--quoted",action="store_true",help="Use the expanded training set with paired literal titles")
    args = parser.parse_args()
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        result = compare(root,quoted=args.quoted)
        output = "EVIDENCIA-CONTEXTO-ROLES.json" if args.quoted else "EVIDENCIA-CONTEXTO-ENTIDADES.json"
        save(DOCS/output,result)
        for name,item in result["comparisons"].items():
            print(name,item["validation"]["metrics"],item["synthetic"]["metrics"])
    finally:
        lock.unlink()


if __name__=="__main__":
    main()
