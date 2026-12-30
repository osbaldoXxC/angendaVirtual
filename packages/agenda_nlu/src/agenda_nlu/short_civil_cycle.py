"""Resumable development experiment for short, unquoted civil titles."""
from .auto_pipeline import check, read
from .civil_augmentation import experiment
from .civil_context import score_profile
from .civil_probe import measure, probes
from .context_entities import BOUNDS, SHORT_TITLES
from .context_training import DOCS, development
from .corpus5000 import load_package
from .curation import encode
from .intent_probe import key
from .owner_approval import local_directory
from .pilot import digest
from .specialist_cache import require_development
from .specialist_cycle import step
from .subword_turn import load_predictor


def diagnostic_cases(occupied):
    """Diagnostics are synthetic and excluded from all training data."""
    seen={key(text) for text in occupied}
    cases=list(probes(short=True))
    for case in cases:
        normalized=key(case["text"])
        if normalized in seen:
            raise ValueError("Duplicate diagnostic")
        seen.add(normalized)
    return cases


def decoder(root,model,report,profile,probe_sha):
    require_development(model)
    require_development(report)
    check(report["input_sha256"],model["input_sha256"])
    check(report["validation_sha256"],model["validation_sha256"])
    check(report["probes_sha256"],probe_sha)
    check(set(report["profile"]),{"crf_profile","crf_directory","crf_sha256"})
    check(report["profile"]["crf_profile"],profile)
    return load_predictor(root,dict(model,**report["profile"]),int8=True)


def run(root):
    original=read(DOCS/"EVIDENCIA-LUGARES-CIVILES.json")["development"]
    reference=read(DOCS/"EVIDENCIA-LIMITES-LUGARES.json")
    probe_sha=digest(encode(list(probes())))
    baseline=decoder(root,original,reference,BOUNDS,probe_sha)
    def profile(name,model,kind=SHORT_TITLES):
        def build(prior):
            if prior:
                # Never independently trust an artifact path from a checkpoint.
                folder="context-"+model["input_sha256"][:16]+"-"+kind
                check(prior["profile"]["crf_directory"],folder)
                if (root/folder).exists():
                    return prior
            return score_profile(root,model,kind,probe_sha)
        report,_=step(DOCS/("EVIDENCIA-"+name+".json"),build)
        return decoder(root,model,report,kind,probe_sha)
    features=profile("TITULOS-CORTOS",original)
    report,state=step(DOCS/"EVIDENCIA-CIVIL-BREVE.json",
        lambda prior:experiment(root,expand_locations=True,short_titles=True,resume=prior))
    if report is None:
        return state,{}
    model=report["development"]
    earlier=development(root,original)
    updated=development(root,model)
    check(updated[:len(earlier)],earlier)
    check(model["validation_sha256"],original["validation_sha256"])
    augmented=profile("LIMITES-BREVES",model)
    bounds_augmented=profile("CONTROL-BREVES",model,BOUNDS)
    cases=diagnostic_cases([r.text for r in updated]+[r["text"] for r in load_package()[0].values()])
    scores={label:measure(cases,*pair) for label,pair in
            (("bounds",baseline),("features",features),("augmented",augmented))}
    result=dict(scope="Synthetic development only. No activation or human approval.",
                baseline_sha256=original["input_sha256"],input_sha256=model["input_sha256"],
                probes_sha256=digest(encode(cases)),count=len(cases),comparisons=scores,
                test_evaluated=False,holdout_evaluated=False,activated=False)
    step(DOCS/"EVIDENCIA-TRANSFERENCIA-BREVES.json",lambda _:result)
    control=measure(cases,*bounds_augmented)
    step(DOCS/"EVIDENCIA-TRANSFERENCIA-CONTROL-BREVES.json",
         lambda _:dict(result,comparisons={"bounds_augmented":control}))
    return state,{k:(v["raw"]["exact_frames"],v["roles"]["EVENT_TITLE"]["correct"])
                  for k,v in dict(scores,bounds_augmented=control).items()}


if __name__=="__main__":
    import torch
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    root=local_directory()/"weak"
    lock=root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        print(run(root))
    finally:
        lock.unlink()
