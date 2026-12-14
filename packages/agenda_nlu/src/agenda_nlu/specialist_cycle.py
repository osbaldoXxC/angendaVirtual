"""Resume local development branches. No publication or access to blind labels."""
import json
from pathlib import Path

from .auto_pipeline import check, read, save
from .context_training import DOCS
from .curation import encode
from .owner_approval import local_directory
from .pilot import digest
from .specialist_cache import require_development
from .subword_turn import civil_evidence, dialogue_evidence, load_predictor, refusal_evidence


def step(path,produce):
    """Existing evidence pins the experiment. Never overwrite a different run."""
    prior=read(path) if path.exists() else None
    result=produce(prior)
    if result is None:
        return None,"sufficient_coverage"
    if prior is not None:
        check(result,prior)
    else:
        save(path,result)
    return result,("reused" if result is prior else "built")


def probe(prior,model,parent,fingerprint,build):
    result=prior if prior is not None else build()
    require_development(result)
    check(result["input_sha256"],model["input_sha256"])
    check(result["baseline_sha256"],parent["input_sha256"])
    check(result["probes_sha256"],fingerprint)
    return result


def contextual(root,prior,model,probes_sha):
    from .civil_context import compare
    from .context_entities import BOUNDS
    if prior is not None:
        require_development(prior)
        check(prior["input_sha256"],model["input_sha256"])
        check(prior["validation_sha256"],model["validation_sha256"])
        check(prior["probes_sha256"],probes_sha)
        check(prior["profile"]["crf_profile"],BOUNDS)
        expected="context-"+model["input_sha256"][:16]+"-"+BOUNDS
        check(prior["profile"]["crf_directory"],expected)
        if (root/expected).exists():
            return prior
    return compare(root,profile_name=BOUNDS,locations=True)


def branch(root,name):
    from . import civil_augmentation, civil_probe, dialogue_experiment, dialogue_probe
    base=refusal_evidence(DOCS)
    if name=="short_titles":
        from .short_civil_cycle import run
        status,_=run(root)
        if status=="sufficient_coverage":
            return {"status":status}
        selected=civil_evidence(DOCS,base,short_titles=True)
        load_predictor(root,selected,int8=True)
        return dict(status="verified",fit=status,input_sha256=selected["input_sha256"],
                    train=selected["train_count"],validation=selected["validation_count"],
                    int8_sha256=selected["artifacts"]["intent.int8.onnx"],crf_sha256=selected["crf_sha256"])
    if name=="dialogue":
        source="DIALOGO-LITERAL"
        diagnostic="TRANSFERENCIA-DIALOGO"
        fit=lambda prior:dialogue_experiment.experiment(root,resume=prior)
        controls=[(k,v) for k,items in dialogue_probe.CONTROLS.items() for v in items]
        fingerprint=digest(json.dumps(controls,ensure_ascii=False).encode())
        score=lambda:dialogue_probe.diagnostics(root)
    elif name=="civil":
        source="LUGARES-CIVILES"
        diagnostic="TRANSFERENCIA-LUGARES"
        fit=lambda prior:civil_augmentation.experiment(root,expand_locations=True,resume=prior)
        fingerprint=digest(encode(list(civil_probe.probes())))
        score=lambda:civil_probe.diagnostics(root,locations=True)
    else:
        raise ValueError("Unknown experiment")
    report,fit_state=step(DOCS/("EVIDENCIA-"+source+".json"),fit)
    if report is None:
        return {"status":fit_state}
    model=report["development"]
    _,probe_state=step(DOCS/("EVIDENCIA-"+diagnostic+".json"),
        lambda prior:probe(prior,model,base,fingerprint,score))
    result=dict(status="verified",fit=fit_state,diagnostics=probe_state,input_sha256=model["input_sha256"],
                train=model["train_count"],validation=model["validation_count"])
    if name=="civil":
        _,result["context"]=step(DOCS/"EVIDENCIA-LIMITES-LUGARES.json",
            lambda prior:contextual(root,prior,model,fingerprint))
        selected=civil_evidence(DOCS,base)
        load_predictor(root,selected,int8=True)
    else:
        selected=dialogue_evidence(DOCS,base)
    check(selected["input_sha256"],model["input_sha256"])
    result["int8_sha256"]=selected["artifacts"]["intent.int8.onnx"]
    result["crf_sha256"]=selected["crf_sha256"]
    return result


def cycle(root:Path):
    lock=root/"cycle.lock"
    lock.touch(exist_ok=False)
    try:
        state=dict(status="running",branches={},test_evaluated=False,holdout_evaluated=False,activated=False)
        path=root/"specialist-cycle.json"
        save(path,state)
        for name in ("dialogue","civil","short_titles"):
            try:
                if name=="short_titles" and state["branches"]["civil"]["status"]!="verified":
                    result=dict(status="blocked",reason="civil_dependency")
                else:
                    result=branch(root,name)
            except (ValueError,KeyError,OSError,TypeError,RuntimeError,ImportError) as error:
                # No text, path, signed decision or exception payload in the checkpoint.
                reason=("owner_sync" if str(error).startswith("Rebuild development after new owner decisions")
                        else type(error).__name__)
                result=dict(status="blocked",reason=reason)
            state["branches"][name]=result
            save(path,state)
        state["status"]="partial" if any(r["status"]=="blocked" for r in state["branches"].values()) else "ready"
        save(path,state)
        return state
    finally:
        lock.unlink()


if __name__=="__main__":
    import torch
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    result=cycle(local_directory()/"weak")
    print(json.dumps(result,ensure_ascii=False))
    if result["status"]!="ready":
        raise SystemExit(1)
