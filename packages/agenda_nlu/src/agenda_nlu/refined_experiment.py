"""Rebuild both heads on refined, train-only annotations and quarantine uncertain rows."""
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

import torch

from .auto_pipeline import check, read, save
from .curation import encode, save_version
from .fit_policy import POLICY, entity_name
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .refined_crf import train_crf
from .semantic_catalog import load_catalog
from .semantic_refinement import refine_development, METHOD
from .subword_experiment import DOCS, run
from .weak_training import load_records


def store_entities(root, rows, sha):
    directory = root / entity_name(sha)
    if directory.resolve().parent != root.resolve():
        raise ValueError("Invalid entity directory")
    tags = {"O":0}
    for label in sorted(load_catalog()["entities"]):
        for prefix in ("B-", "I-"):
            tags[prefix+label]=len(tags)
    training = [r for r in rows if r.split=="train" and r.intent!="OUT_OF_SCOPE"]
    if not directory.exists():
        raw = train_crf(training)
        with TemporaryDirectory(dir=root) as temp:
            stage = Path(temp)/"entities"
            stage.mkdir()
            (stage/"entities.crfsuite").write_bytes(raw)
            save(stage/"metadata.json",dict(tags=tags))
            save(stage/"hybrid.json",dict(input_sha256=sha, crf_sha256=digest(raw), train=len(training),
                                          training_policy=POLICY))
            stage.rename(directory)
    evidence = read(directory/"hybrid.json")
    check(evidence["training_policy"],POLICY)
    check(evidence["train"],len(training))
    check(read(directory/"metadata.json")["tags"], tags)
    check(evidence["input_sha256"], sha)
    check(evidence["crf_sha256"], digest((directory/"entities.crfsuite").read_bytes()))


def experiment(root):
    base = read(DOCS/"EVIDENCIA-AMPLIACION-POR-FAMILIAS.json")
    source = base["development"]["input_sha256"]
    if len(source)!=64 or any(c not in "0123456789abcdef" for c in source):
        raise ValueError("Invalid development identity")
    path = root / ("development-"+source[:16]+".jsonl")
    check(digest(path.read_bytes()), source)
    original = list(read_lines(path))
    refined, excluded, reasons = refine_development(original)
    evidence = read(DOCS/"EVIDENCIA-CORRECCION-ORIGINALES.json")
    validation = encode([r for r in refined if r["split"]=="validation"])
    check(digest(validation), evidence["validation_sha256"])
    check(len(original),len(refined)+len(excluded))
    data = save_version(root, "development", encode(refined))
    quarantine = save_version(root, "refinement-quarantine", encode(excluded))
    rows, sha = load_records(root/data["file"],development_only=True)
    check(sha, data["sha256"])
    store_entities(root, rows, sha)
    config = base["development"]["training"]["configuration"]
    result = run(root,evidence,fit_options=config,intent_source=sha,refined_entities=True)
    prior = {r["id"]:r for r in original}
    added = Counter(e["label"] for r in refined if r["split"]=="train" for e in r["entities"]
                    if e not in prior[r["id"]]["entities"])
    return dict(method=METHOD, original_sha256=source, quarantine=quarantine, reasons=reasons,
                changed_entities=dict(sorted(added.items())), development=result)


def main():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        result = experiment(root)
        save(DOCS/"EVIDENCIA-REFINAMIENTO-BIO.json", result)
        model = result["development"]
        print(result["reasons"], model["validation_frames"], model["diagnostics"]["correct"], model["exports"])
    finally:
        lock.unlink()


if __name__=="__main__":
    main()
