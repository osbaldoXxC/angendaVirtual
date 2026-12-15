"""Expand weak slot coverage, preserving the existing validation and diagnostic sets."""
from collections import Counter

import torch

from .auto_pipeline import check, read, save
from .context_experiment import evaluate
from .context_training import DOCS, development
from .corpus5000 import load_package
from .curation import encode, save_version
from .frame_probes import probes
from .intent_probe import PROBES
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .refined_experiment import store_entities
from .rejection_probe import CASES
from .slot_expansion import generate
from .slot_templates import templates
from .subword_experiment import run
from .subword_turn import load_predictor
from .weak_training import load_records


def prepare_families(root, *, patterns=None, legacy_titles=False):
    base = read(DOCS/"EVIDENCIA-AMPLIACION-CIVIL.json")["development"]
    diagnostic = read(DOCS/"EVIDENCIA-CONTEXTO-ENTIDADES.json")
    check(base["input_sha256"],diagnostic["input_sha256"])
    check(base["directory"],diagnostic["classifier"])
    development(root,base)
    original = list(read_lines(root/("development-"+base["input_sha256"][:16]+".jsonl")))
    package, origins = load_package()
    guards = [*original,*package.values(),*(dict(text=t) for group in PROBES.values() for t in group),
              *(dict(text=t) for t in CASES)]
    sample = probes(guards)
    check(digest(encode(sample)),diagnostic["synthetic_sha256"])
    baseline = diagnostic["comparisons"]["baseline"]["synthetic"]
    additions, skipped = generate(templates() if patterns is None else patterns,[*guards,*sample],baseline["missing"],
                                  legacy_titles=legacy_titles)
    if not additions:
        raise ValueError("No independent slot families")
    groups = {r["group"] for r in additions}
    if groups.intersection(origin.get(k) for origin in origins.values() for k in ("template_family","split_group")):
        raise ValueError("Unexpected original family collision")
    check(probes([*guards,*additions]),sample)
    return original,additions,skipped,sample,base,diagnostic


def experiment(root, *, patterns=None):
    original,additions,skipped,sample,base,diagnostic = prepare_families(root,patterns=patterns)
    groups = {r["group"] for r in additions}
    baseline = diagnostic["comparisons"]["baseline"]["synthetic"]
    info = save_version(root,"development",encode(original+additions))
    rows, sha = load_records(root/info["file"],development_only=True)
    check(sha,info["sha256"])
    # External requests train only the refusal class, never the entity head.
    entities = [r for r in rows if r.intent!="OUT_OF_SCOPE"]
    store_entities(root,entities,sha)
    model = run(root,read(DOCS/"EVIDENCIA-CORRECCION-ORIGINALES.json"),
                fit_options=base["training"]["configuration"],intent_source=sha,refined_entities=True)
    directory,infer = load_predictor(root,model,int8=True)
    _, synthetic = evaluate(sample,lambda text:infer(directory,text))
    return dict(scope="Adaptive synthetic development diagnostics. Not independent evaluation.",
                baseline_sha256=base["input_sha256"],baseline_frames=base["validation_frames"],
                added=len(additions),added_families=len(groups),skipped_families=skipped,
                by_intent=dict(Counter(r["intent"] for r in additions)),
                entity_train=sum(r.split=="train" for r in entities),
                synthetic_sha256=diagnostic["synthetic_sha256"],before=baseline,
                after=synthetic,development=model)


def main():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        report = experiment(root)
        save(DOCS/"EVIDENCIA-AMPLIACION-ENTIDADES.json",report)
        print(report["by_intent"],report["development"]["validation_frames"],report["after"]["metrics"])
    finally:
        lock.unlink()


if __name__=="__main__":
    main()
