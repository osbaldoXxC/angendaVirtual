"""Validate a training-fold choice on frozen development data with a fixed INT8 classifier."""
import torch

from .auto_pipeline import check, read, save
from .context_entities import PHRASES, TEMPORAL
from .context_experiment import evaluate
from .context_training import DOCS, build, development
from .corpus5000 import load_package
from .curation import encode
from .frame_probes import probes
from .owner_approval import local_directory
from .phrase_folds import select, summarize
from .pilot import digest, read_lines
from .subword_turn import load_predictor, refusal_evidence


def verify_selection(selection, base):
    check(selection["input_sha256"], base["input_sha256"])
    check(selection["classifier"], base["directory"])
    if any(selection[key] is not False for key in ("activated","test_evaluated","holdout_evaluated")):
        raise ValueError("Selection must use only internal training folds")
    comparisons = selection["comparisons"]
    check(set(comparisons), {"baseline", TEMPORAL, PHRASES})
    for item in comparisons.values():
        check(len(item["folds"]), 3)
        check(summarize(item["folds"]), item["summary"])
    check(select(comparisons), selection["selected"])
    return selection["selected"]


def compare(root):
    base = refusal_evidence(DOCS)
    selection_path = DOCS/"EVIDENCIA-TRAMOS-FAMILIAS.json"
    selected = verify_selection(read(selection_path),base)
    rows = development(root,base)
    all_rows = list(read_lines(root/("development-"+base["input_sha256"][:16]+".jsonl")))
    candidates,_ = load_package()
    samples = dict(validation=[r for r in all_rows if r["split"]=="validation"],
                   synthetic=probes([*all_rows,*candidates.values()]))
    synthetic_sha = digest(encode(samples["synthetic"]))
    check(synthetic_sha,read(DOCS/"EVIDENCIA-TITULOS-LITERALES.json")["synthetic_sha256"])
    reference, comparisons = {}, {}
    for variant in dict.fromkeys(("baseline", selected)):
        model = base
        if variant!="baseline":
            directory = build(root,base,rows,profile=variant)
            metadata = read(directory/"hybrid.json")
            model = dict(base,crf_directory=directory.name,crf_sha256=metadata["crf_sha256"],crf_profile=variant)
        directory,infer = load_predictor(root,model,int8=True)
        result = {key:model[key] for key in ("crf_directory","crf_sha256")}
        for split,data in samples.items():
            intents,summary = evaluate(data,lambda text:infer(directory,text))
            check(intents,reference.setdefault(split,intents))
            if variant=="baseline" and split=="validation":
                check(summary["metrics"],base["validation_frames"])
            result[split] = summary
        comparisons[variant] = result
    return dict(scope="Frozen weak validation and synthetic diagnostics after training-only selection.",
                input_sha256=base["input_sha256"],classifier=base["directory"],selected=selected,
                selection_sha256=digest(selection_path.read_bytes()),validation_sha256=base["validation_sha256"],
                synthetic_sha256=synthetic_sha,comparisons=comparisons,
                activated=False,test_evaluated=False,holdout_evaluated=False)


if __name__=="__main__":
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        result = compare(root)
        save(DOCS/"EVIDENCIA-EXTRACCION-FRASES.json",result)
        for name,item in result["comparisons"].items():
            print(name,item["validation"]["metrics"],item["synthetic"]["metrics"])
    finally:
        lock.unlink()
