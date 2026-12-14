"""Add synthetic civil training families only when literal end dates lack coverage."""
from collections import Counter
from pathlib import Path

import torch

from .active_learning import read_state
from .auto_pipeline import check, read, save
from .civil_templates import METHOD, MULTI, SHORT, SOURCE, generate, generate_short
from .context_training import DOCS, development
from .curation import checked, encode, save_version
from .dialogue_experiment import check_owner_sync
from .intent_probe import PROBES, key
from .owner_approval import local_directory, owner_key
from .pilot import digest, read_lines
from .refined_experiment import store_entities
from .selective_cli import decisions
from .subword_experiment import run
from .subword_turn import load_predictor, refusal_evidence
from .weak_augmentation_experiment import check_isolation
from .weak_training import load_records


def isolated(extra, occupied, protected, reserved):
    """A collision suppresses the entire paraphrase family, regardless of labels."""
    seen = {key(text) for text in occupied}
    forbidden = [key(text).split() for text in protected]
    starts = {tuple(words[:3]) for words in forbidden if len(words)>=3}
    sets = list(map(set,forbidden))
    blocked = set(reserved)
    ids = set()
    for item in extra:
        if (item["split"]!="train" or item["reviewed_by_human"] is not False or
                item["intent"]!="CREATE_EVENT" or item["source"]!=SOURCE or item["annotation_method"] not in (METHOD,MULTI,SHORT) or
                not item["group"] or item["id"] in ids or
                item["text_sha256"]!=digest(item["text"].encode())):
            raise ValueError("Invalid civil augmentation source")
        check(item["provenance"],dict(id=item["id"],text_sha256=item["text_sha256"],source=SOURCE,
             template_family=item["group"],split_group=item["group"],scenario_group="synthetic_civil"))
        checked(item)
        ids.add(item["id"])
        normalized = key(item["text"])
        words = normalized.split()
        vocab = set(words)
        if (normalized in seen or tuple(words[:3]) in starts or
                any(4*len(vocab & other)>=3*len(vocab | other) for other in sets)):
            blocked.add(item["group"])
        seen.add(normalized)
    return [r for r in extra if r["group"] not in blocked]


def experiment(root, *, expand_locations=False, short_titles=False, resume=None):
    base = refusal_evidence(DOCS)
    prior = development(root,base)
    source = list(read_lines(root/("development-"+base["input_sha256"][:16]+".jsonl")))
    rows,index,_ = read_state(root)
    accepted,conflicts,_ = decisions(root,Path.home()/"Downloads",owner_key())
    check_owner_sync(source,rows,index,accepted,conflicts)
    training = [r for r in prior if r.split=="train"]
    counts = Counter(s.entity_type for r in training if r.intent=="CREATE_EVENT" for s in r.spans)
    proposed = generate(training,expand_locations=expand_locations)
    if short_titles:
        if not expand_locations:
            raise ValueError("Short titles require the location controls")
        additions = generate_short(training)
        if not additions:
            return None
        proposed.extend(additions)
    if not proposed:
        return None
    protected = [rows[k]["text"] for k,v in index.items() if v["split"]!="train"]
    protected.extend(text for texts in PROBES.values() for text in texts)
    extra = isolated(proposed,[r["text"] for r in rows.values()]+[r.text for r in prior],
                     protected,{v["group"] for v in index.values()}|{r.group for r in prior})
    if not extra or any(r["id"] in index for r in extra):
        raise ValueError("Civil families collide with reserved examples")
    if short_titles:
        retained = [r for r in extra if r["annotation_method"]!=SHORT]
        original = read(DOCS/"EVIDENCIA-LUGARES-CIVILES.json")
        check(digest(encode(retained)),original["added_sha256"])
        check(digest(encode(source+retained)),original["development"]["input_sha256"])
        if len(extra)==len(retained):
            raise ValueError("No isolated short title families")
    dataset = save_version(root,"development",encode(source+extra))
    updated,sha = load_records(root/dataset["file"],development_only=True)
    check(sha,dataset["sha256"])
    check(updated[:len(prior)],prior)
    check_isolation(updated)
    check(digest(encode([r for r in source+extra if r["split"]=="validation"])),base["validation_sha256"])
    if resume is not None:
        from .specialist_cache import cached_model
        check(resume["methods"],sorted({r["annotation_method"] for r in extra}))
        check(resume["groups"],len({r["group"] for r in extra}))
        if cached_model(root,resume,base,sha,extra,updated):
            return resume
    print("Civil training additions",len(extra),"prior end dates",counts["END_DATE"],flush=True)
    store_entities(root,updated,sha)
    print("Trained civil BIO",flush=True)
    model = run(root,read(DOCS/"EVIDENCIA-CORRECCION-ORIGINALES.json"),
                fit_options=base["training"]["configuration"],intent_source=sha,refined_entities=True)
    check(model["train_count"],len(training)+len(extra))
    check(model["validation_sha256"],base["validation_sha256"])
    load_predictor(root,model,int8=True)
    return dict(scope="Synthetic civil development only. No deployment or owner approval.",
                baseline_sha256=base["input_sha256"],previous_creation_end_dates=counts["END_DATE"],
                added=len(extra),excluded=len(proposed)-len(extra),added_sha256=digest(encode(extra)),
                methods=sorted({r["annotation_method"] for r in extra}),
                groups=len({r["group"] for r in extra}),
                roles=dict(Counter(s["label"] for r in extra for s in r["entities"])),development=model)


if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("--locations",action="store_true")
    args=parser.parse_args()
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        result = experiment(root,expand_locations=args.locations)
        if result:
            save(DOCS/("EVIDENCIA-LUGARES-CIVILES.json" if args.locations else "EVIDENCIA-CIVIL.json"),result)
            print(result["development"]["validation_frames"])
        else:
            print("Civil end-date coverage already met in training.")
    finally:
        lock.unlink()
