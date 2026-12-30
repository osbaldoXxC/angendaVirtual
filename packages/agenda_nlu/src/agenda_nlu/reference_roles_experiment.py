"""Replace mistaken training roles without altering the frozen validation data."""
from collections import Counter
from pathlib import Path

import torch

from .auto_pipeline import check, read, save
from .context_experiment import evaluate
from .context_training import DOCS, development
from .corpus5000 import load_package
from .curation import checked, encode, prepare, save_version
from .frame_probes import probes
from .owner_approval import local_directory, owner_key
from .pilot import digest, read_lines
from .quoted_diagnostics import cases, measure
from .refined_experiment import store_entities
from .selective_cli import decisions
from .slot_expansion import QUOTED, render
from .slot_templates import pairs
from .subword_experiment import run
from .subword_turn import load_predictor
from .weak_augmentation_experiment import check_isolation
from .weak_training import load_records


def replace_roles(original, curated, excluded):
    """Retain identifiers and split assignments. No fallback to suspect originals."""
    fresh = {r["id"]:r for r in curated}
    check(len(fresh),len(curated))
    replacements = {r["id"]:r for intent,template in pairs() for r in render(intent,template)[1]}
    kept,stats = [],Counter()
    for row in original:
        key = row["id"]
        if row["split"]=="validation":
            check(fresh[key],row)
            kept.append(row)
            continue
        check(row["split"],"train")
        if row["source"]=="synthetic-slots-es-v1" and row["intent"] in QUOTED:
            item = replacements[key]
            for field in ("text","intent","group","text_sha256","pattern_sha256","reviewed_by_human"):
                check(row[field],item[field])
            check(row["entities"],[dict(item["entities"][0],label="EVENT_TITLE")])
            item = dict(item,prior_annotation_sha256=digest(encode([row])))
            stats["EVENT_REFERENCE"]+=1
        elif row["source"].startswith("synthetic-"):
            item = row
        elif key in excluded:
            if excluded[key]!="unclear_quoted_role" or row.get("reviewed_by_human") is not False:
                raise ValueError("Changed original eligibility. Rebuild from current curation.")
            stats["quarantined"]+=1
            continue
        else:
            candidate = fresh[key]
            for field in ("text","group","split","intent","reviewed_by_human"):
                check(row[field],candidate[field])
            if candidate.get("annotation_method")=="quoted-roles-es-v1":
                previous = {e["label"]:e for e in row["entities"]}
                for entity in candidate["entities"]:
                    if entity["label"] not in previous:
                        stats[entity["label"]]+=1
                    else:
                        check(previous.pop(entity["label"]),entity)
                check(previous,{})
                item = candidate
            else:
                check(candidate["entities"],row["entities"])
                item = row
        kept.append(checked(item))
    if not stats["EVENT_REFERENCE"] or not stats["MODALITY"] or not stats["EVENT_TITLE"]:
        raise ValueError("Incomplete repair")
    return kept,dict(stats)


def experiment(root):
    base = read(DOCS/"EVIDENCIA-INTERVALOS-LITERALES.json")["development"]
    accepted,conflicts,_ = decisions(root,Path.home()/"Downloads",owner_key())
    snapshot = root/("development-"+base["input_sha256"][:16]+".jsonl")
    if snapshot.exists():
        development(root,base)
        original = list(read_lines(snapshot))
    else:
        from .literal_experiment import historical_intervals
        original = historical_intervals(root,accepted,conflicts)
    cycle = prepare(root,accepted,conflicts,version="curated-es-v7")
    def verified(name):
        entry = cycle[name]
        data = list(read_lines(root/entry["file"]))
        check(digest(encode(data)),entry["sha256"])
        return data
    excluded = {r["id"]:r["reason"] for r in verified("quarantine")}
    updated,stats = replace_roles(original,verified("development"),excluded)
    data = save_version(root,"development",encode(updated))
    rows,sha = load_records(root/data["file"],development_only=True)
    check(sha,data["sha256"])
    check_isolation(rows)
    check(digest(encode([r for r in updated if r["split"]=="validation"])),base["validation_sha256"])
    package,_ = load_package()
    sample = probes([*updated,*package.values()])
    check(digest(encode(sample)),read(DOCS/"EVIDENCIA-TITULOS-LITERALES.json")["synthetic_sha256"])
    print(stats,flush=True)
    store_entities(root,rows,sha)
    model = run(root,read(DOCS/"EVIDENCIA-CORRECCION-ORIGINALES.json"),
                fit_options=base["training"]["configuration"],intent_source=sha,refined_entities=True)
    directory,infer = load_predictor(root,model,int8=True)
    _,synthetic = evaluate(sample,lambda text:infer(directory,text))
    return dict(scope="Automatic training correction. No activation or human approval.",
                baseline_sha256=base["input_sha256"],curation=cycle["version"],changes=stats,
                curated_input=cycle["development"],quarantine=cycle["quarantine"],
                synthetic=synthetic,titles=measure(cases(),directory,infer),development=model)


def main():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = experiment(root)
        save(DOCS/"EVIDENCIA-ROLES-CITADOS.json",report)
        print(report["development"]["validation_frames"],report["synthetic"]["metrics"])
    finally:
        lock.unlink()


if __name__=="__main__":
    main()
