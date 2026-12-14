"""Isolate the impact of newly recovered original train families on the title model."""
from collections import Counter
from pathlib import Path

import torch

from .auto_pipeline import check, read, save
from .civil_experiment import compare_heads, extend
from .context_experiment import evaluate
from .context_training import DOCS, development
from .corpus5000 import load_package
from .curation import encode, prepare, save_version
from .frame_probes import probes
from .owner_approval import local_directory, owner_key
from .pilot import digest, read_lines
from .quoted_diagnostics import cases, measure
from .refined_experiment import store_entities
from .selective_cli import decisions
from .subword_experiment import run
from .subword_turn import load_predictor, quoted_evidence
from .weak_augmentation_experiment import check_isolation
from .weak_training import load_records


def experiment(root, *, ranges=False):
    base = quoted_evidence(DOCS)
    development(root,base)
    original = list(read_lines(root/("development-"+base["input_sha256"][:16]+".jsonl")))
    accepted, conflicts, _ = decisions(root,Path.home()/"Downloads",owner_key())
    cycle = prepare(root,accepted,conflicts,version="curated-es-v6" if ranges else "curated-es-v5")
    current = list(read_lines(root/cycle["development"]["file"]))
    check(digest(encode(current)),cycle["development"]["sha256"])
    additions = extend(original,current,method="literal-es-v1")
    counts = dict(sorted(Counter(r["provenance"]["template_family"] for r in additions).items()))
    if ranges:
        previous = read(DOCS/"EVIDENCIA-CORRECCION-LITERAL.json")
        check(previous["baseline_sha256"],base["input_sha256"])
        check({k:v for k,v in counts.items() if k!="consulta_busqueda:02"},previous["additions"])
        if not counts.get("consulta_busqueda:02"):
            raise ValueError("No literal date intervals to compare")
    check(len(additions),cycle["selected"]["train"]["literal_grammar"])
    combined = original+additions
    package,_ = load_package()
    sample = probes([*combined,*package.values()])
    check(digest(encode(sample)),read(DOCS/"EVIDENCIA-TITULOS-LITERALES.json")["synthetic_sha256"])
    data = save_version(root,"development",encode(combined))
    rows,sha = load_records(root/data["file"],development_only=True)
    check(data["sha256"],sha)
    check_isolation(rows)
    print("Recovered",counts,"quarantine",cycle["quarantine"]["rows"],flush=True)
    store_entities(root,rows,sha)
    trial = run(root,read(DOCS/"EVIDENCIA-CORRECCION-ORIGINALES.json"),
                fit_options=base["training"]["configuration"],intent_source=sha,refined_entities=True)
    directory,infer = load_predictor(root,trial,int8=True)
    _,synthetic = evaluate(sample,lambda text:infer(directory,text))
    return dict(scope="Automatic train corrections. Fixed weak validation and adaptive diagnostics only.",
                baseline_sha256=base["input_sha256"],curation=cycle["version"],
                curated_input=cycle["development"],quarantine=cycle["quarantine"],additions=counts,
                rejected_only=sum(r.split=="train" and r.intent=="OUT_OF_SCOPE" for r in rows),
                intent_by_extractor=compare_heads(root,base,trial,label="literal"),
                synthetic=synthetic,titles=measure(cases(),directory,infer),development=trial)


if __name__=="__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--ranges", action="store_true")
    args = parser.parse_args()
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        result = experiment(root,ranges=args.ranges)
        name = "EVIDENCIA-INTERVALOS-LITERALES.json" if args.ranges else "EVIDENCIA-CORRECCION-LITERAL.json"
        save(DOCS/name,result)
        print(result["development"]["validation_frames"],result["synthetic"]["metrics"])
    finally:
        lock.unlink()
