"""Rebuild a dialogue-aware development model on curated original training families."""
from collections import Counter
from pathlib import Path
import torch

from .active_learning import read_state
from .auto_pipeline import check,read,save
from .context_training import development,DOCS
from .curation import encode,owner_example,save_version
from .dialogue_corrections import additions,METHOD
from .owner_approval import local_directory,owner_key
from .pilot import digest,read_lines
from .refined_experiment import store_entities
from .selective_cli import decisions
from .subword_experiment import run
from .subword_turn import refusal_evidence,load_predictor
from .weak_augmentation_experiment import check_isolation
from .weak_training import load_records


def check_owner_sync(source, rows, index, accepted, conflicts):
    stale = "Rebuild development after new owner decisions before extending this experiment"
    expected = {}
    for identity, decision in accepted.items():
        assignment = index[identity]
        if (decision["reviewed_by_human"] is not True or decision["split"]!=assignment["split"]
                or assignment["split"] not in ("train", "holdout")):
            raise ValueError(stale)
        if assignment["split"]=="train":
            example, _ = owner_example(identity, rows[identity]["text"], assignment, decision)
            if example is not None:
                expected[identity] = example
    conflicts = set(conflicts)
    for row in source:
        identity = row["id"]
        if identity in conflicts:
            raise ValueError(stale)
        if (identity in accepted or row.get("reviewed_by_human", False) is not False
                or row.get("source", "").startswith("owner/")):
            if row.get("reviewed_by_human") is not True or row!=expected.pop(identity, None):
                raise ValueError(stale)
    if expected:
        raise ValueError(stale)


def experiment(root, *, resume=None):
    base = refusal_evidence(DOCS)
    prior = development(root,base)
    accepted,conflicts,_ = decisions(root,Path.home()/"Downloads",owner_key())
    rows,index,weak = read_state(root)
    source = list(read_lines(root/("development-"+base["input_sha256"][:16]+".jsonl")))
    check_owner_sync(source,rows,index,accepted,conflicts)
    extra,skipped = additions(rows,index,weak,source,set(accepted)|set(conflicts))
    if {row["intent"] for row in extra}!={"PROVIDE_INFORMATION","REJECT_ACTION"}:
        raise ValueError("Expected answers and proposal rejections")
    dataset = save_version(root,"development",encode(source+extra))
    updated,sha = load_records(root/dataset["file"],development_only=True)
    check(dataset["sha256"],sha)
    check(updated[:len(prior)],prior)
    check_isolation(updated)
    check(digest(encode([r for r in source+extra if r["split"]=="validation"])),base["validation_sha256"])
    distribution = dict(Counter(r["provenance"]["template_family"] for r in extra))
    if resume is not None:
        from .specialist_cache import cached_model
        check(resume["annotation_method"],METHOD)
        check(resume["families"],distribution)
        if cached_model(root,resume,base,sha,extra,updated):
            return resume
    print("Recovered",distribution,"skipped",skipped,flush=True)
    store_entities(root,updated,sha)
    print("Trained BIO",flush=True)
    model = run(root,read(DOCS/"EVIDENCIA-CORRECCION-ORIGINALES.json"),
                fit_options=base["training"]["configuration"],intent_source=sha,refined_entities=True)
    check(model["train_count"],base["train_count"]+len(extra))
    check(model["validation_sha256"],base["validation_sha256"])
    load_predictor(root,model,int8=True)
    return dict(scope="Train-only literal dialogue roles. Context is mandatory. No action, activation or approval.",
                baseline_sha256=base["input_sha256"],annotation_method=METHOD,added=len(extra),
                families=distribution,skipped=skipped,added_sha256=digest(encode(extra)),
                roles=dict(Counter(e["label"] for r in extra for e in r["entities"])),development=model)


if __name__=="__main__":
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        result = experiment(root)
        save(DOCS/"EVIDENCIA-DIALOGO-LITERAL.json",result)
        print(result["development"]["validation_frames"])
    finally:
        lock.unlink()
