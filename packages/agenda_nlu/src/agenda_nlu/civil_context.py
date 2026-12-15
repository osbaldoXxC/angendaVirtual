"""Compare BIO boundaries on frozen validation and separate synthetic diagnostics."""
from .auto_pipeline import check, read, save
from .civil_probe import probes, measure
from .context_entities import INTERVALS, BOUNDS
from .context_experiment import evaluate
from .context_training import DOCS, build, development
from .curation import encode
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .subword_turn import load_predictor, refusal_evidence


def compare(root, *, profile_name=INTERVALS, locations=False):
    parent = refusal_evidence(DOCS)
    base = read(DOCS/("EVIDENCIA-LUGARES-CIVILES.json" if locations else "EVIDENCIA-CIVIL.json"))["development"]
    probe = read(DOCS/("EVIDENCIA-TRANSFERENCIA-LUGARES.json" if locations else "EVIDENCIA-TRANSFERENCIA-CIVIL.json"))
    check(base["validation_sha256"],parent["validation_sha256"])
    check(base["input_sha256"],probe["input_sha256"])
    check(probe["baseline_sha256"],parent["input_sha256"])
    for evidence in (base,probe):
        if any(evidence[k] is not False for k in ("test_evaluated","holdout_evaluated","activated")):
            raise ValueError("Expected a development experiment")
    return score_profile(root,base,profile_name,probe["probes_sha256"])


def score_profile(root,base,profile_name,probes_sha):
    """Fit on train, then compare both decoders on the same development rows."""
    from .specialist_cache import require_development
    require_development(base)
    rows = development(root,base)
    synthetic = list(probes())
    check(digest(encode(synthetic)),probes_sha)
    validation = [r for r in read_lines(root/("development-"+base["input_sha256"][:16]+".jsonl"))
                  if r["split"]=="validation"]
    check(digest(encode(validation)),base["validation_sha256"])
    folder = build(root,base,rows,profile=profile_name)
    metadata = read(folder/"hybrid.json")
    profile = dict(crf_profile=profile_name,crf_directory=folder.name,crf_sha256=metadata["crf_sha256"])
    original,predict = load_predictor(root,base,int8=True)
    directory,updated = load_predictor(root,dict(base,**profile),int8=True)
    before,reference = evaluate(validation,lambda text:predict(original,text))
    after,summary = evaluate(validation,lambda text:updated(directory,text))
    check(before,after)
    check(reference["metrics"],base["validation_frames"])
    return dict(scope="Fixed INT8 classifier. Development-only BIO diagnostics.",
                input_sha256=base["input_sha256"],validation_sha256=base["validation_sha256"],
                probes_sha256=probes_sha,profile=profile,validation=summary,
                synthetic=measure(synthetic,directory,updated),test_evaluated=False,
                holdout_evaluated=False,activated=False)


if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("--bounds",action="store_true")
    parser.add_argument("--locations",action="store_true")
    args=parser.parse_args()
    if args.locations and not args.bounds:
        parser.error("--locations requires --bounds")
    root = local_directory()/"weak"
    lock = root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        result=compare(root,profile_name=BOUNDS if args.bounds else INTERVALS,locations=args.locations)
        path=("EVIDENCIA-LIMITES-LUGARES.json" if args.locations else
              "EVIDENCIA-LIMITES-CIVILES.json" if args.bounds else "EVIDENCIA-INTERVALOS-CIVILES.json")
        save(DOCS/path,result)
        print(result["validation"]["metrics"],result["synthetic"]["raw"],result["synthetic"]["roles"]["END_DATE"])
    finally:
        lock.unlink()
