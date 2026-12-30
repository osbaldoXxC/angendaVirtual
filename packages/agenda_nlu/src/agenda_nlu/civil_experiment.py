"""Compare extra civil/availability families without changing the development reference."""
from collections import Counter
from pathlib import Path

import torch

from .auto_pipeline import check, read, save
from .curation import checked, encode, prepare, save_version
from .fit_policy import valid_entities
from .owner_approval import local_directory, owner_key
from .pilot import digest, read_lines
from .refined_experiment import store_entities
from .selective_cli import decisions
from .subword_experiment import DOCS, evaluate_frames, run
from .subword_turn import load_predictor
from .weak_training import load_records


def extend(original, current, *, method="civil-es-v1"):
    """Historical ablation is meaningful only on a fixed, still eligible base."""
    if method not in ("civil-es-v1","literal-es-v1"):
        raise ValueError("Unknown training correction")
    fresh = {r["id"]:r for r in current}
    prior = {r["id"]:r for r in original}
    check(len(prior),len(original))
    check(len(fresh),len(current))
    check(encode([r for r in current if r["split"]=="validation"]),
          encode([r for r in original if r["split"]=="validation"]))
    for row in original:
        if row["source"].startswith("synthetic-") or row["split"]=="validation":
            continue
        new = fresh.get(row["id"])
        if not new or any(new[k]!=row[k] for k in ("group","split","text","intent","entities")):
            raise ValueError("The base annotations changed. Rebuild the comparison first.")
    additions = []
    for row in current:
        if row.get("annotation_method")!=method:
            continue
        if (row["split"]!="train" or row["id"] in prior or row["reviewed_by_human"] is not False
                or row["intent"] not in (("CREATE_EVENT","CHECK_AVAILABILITY") if method=="civil-es-v1"
                                         else ("CREATE_EVENT","QUERY_EVENTS"))
                or row["provenance"]["text_sha256"]!=digest(row["text"].encode())):
            raise ValueError("Invalid training addition")
        additions.append(checked(row))
    if not additions:
        raise ValueError("No new training examples")
    return additions


def compare_heads(root, base, trial, *, label="civil"):
    """Hold each head constant to distinguish extraction errors from intent changes."""
    check(base["validation_sha256"],trial["validation_sha256"])
    models = {"base":base,label:trial}
    cross = {}
    for name, model in models.items():
        directory, predict = load_predictor(root,model,int8=True)
        path = root/("development-"+model["input_sha256"][:16]+".jsonl")
        rows, sha = load_records(path,development_only=True)
        check(sha,model["input_sha256"])
        check(digest(encode([r for r in read_lines(path) if r["split"]=="validation"])),
              base["validation_sha256"])
        valid = [r for r in rows if r.split=="validation"]
        predictions = [predict(directory,r.text)["intent"] for r in valid]
        cross[name] = {}
        for entity_name, entity_model in models.items():
            check(valid_entities(entity_model["crf_directory"],entity_model["input_sha256"]),True)
            crf = root/entity_model["crf_directory"]
            check(crf.resolve().parent,root.resolve())
            check(digest((crf/"entities.crfsuite").read_bytes()),entity_model["crf_sha256"])
            cross[name][entity_name] = evaluate_frames(crf,valid,predictions)
        check(cross[name][name],model["validation_frames"])
    return cross


def experiment(root):
    comparison = read(DOCS/"EVIDENCIA-REGULARIZACION.json")
    base = comparison["development"]
    fingerprint = base["input_sha256"]
    if len(fingerprint)!=64 or any(c not in "0123456789abcdef" for c in fingerprint):
        raise ValueError("Invalid source hash")
    path = root/("development-"+fingerprint[:16]+".jsonl")
    check(digest(path.read_bytes()),fingerprint)
    original = list(read_lines(path))
    accepted, conflicts, _ = decisions(root,Path.home()/"Downloads",owner_key())
    cycle = prepare(root,accepted,conflicts,version="curated-es-v4")
    check(cycle["version"],"curated-es-v4")
    current = list(read_lines(root/cycle["development"]["file"]))
    check(digest(encode(current)),cycle["development"]["sha256"])
    additions = extend(original,current)
    expanded = save_version(root,"development",encode(original+additions))
    rows, sha = load_records(root/expanded["file"],development_only=True)
    check(sha,expanded["sha256"])
    check(digest(encode([r for r in original if r["split"]=="validation"])),base["validation_sha256"])
    store_entities(root,rows,sha)
    trial = run(root,read(DOCS/"EVIDENCIA-CORRECCION-ORIGINALES.json"),
                fit_options=comparison["selected"],intent_source=sha,refined_entities=True)
    return dict(scope="Automatic training labels. Unchanged weak validation only. No activation.",
                baseline_sha256=fingerprint, baseline_frames=base["validation_frames"],
                curation=cycle["version"], curated_input=cycle["development"], quarantine=cycle["quarantine"],
                additions=dict(sorted(Counter(r["provenance"]["template_family"] for r in additions).items())),
                intent_by_extractor=compare_heads(root,base,trial),development=trial)


def main():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = experiment(root)
        save(DOCS/"EVIDENCIA-AMPLIACION-CIVIL.json",report)
        print(report["additions"],report["development"]["validation_frames"])
    finally:
        lock.unlink()


if __name__=="__main__":
    main()
