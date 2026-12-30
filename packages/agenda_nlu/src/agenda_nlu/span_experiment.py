"""Offline comparison only. The three decoders share the same INT8 classifier."""
from .auto_pipeline import check, read, save
from .context_experiment import evaluate
from .context_training import DOCS, development
from .corpus5000 import load_package
from .curation import encode
from .frame_probes import probes
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .span_agreement import combine
from .subword_turn import load_predictor, quoted_evidence


def experiment(root):
    base = quoted_evidence(DOCS)
    previous = read(DOCS/"EVIDENCIA-CONTEXTO-TITULOS.json")
    check(previous["classifier"],base["directory"])
    check(previous["input_sha256"],base["input_sha256"])
    check(previous["validation_sha256"],base["validation_sha256"])
    development(root,base)
    rows = list(read_lines(root/("development-"+base["input_sha256"][:16]+".jsonl")))
    package,_ = load_package()
    sample = probes([*rows,*package.values()])
    check(digest(encode(sample)),previous["synthetic_sha256"])
    models = []
    for name in ("baseline","automatic","held_out_families"):
        model = dict(base)
        model.update({k:v for k,v in previous["comparisons"][name].items() if k.startswith("crf_")})
        models.append(load_predictor(root,model,int8=True))
    results = {}
    for split,data in (("validation",[r for r in rows if r["split"]=="validation"]),("synthetic",sample)):
        predictions = {r["text"]:[run(path,r["text"]) for path,run in models] for r in data}
        check(len(predictions),len(data))
        for i,name in enumerate(("baseline","automatic","held_out_families")):
            _,scores = evaluate(data,lambda text:predictions[text][i])
            check(scores,previous["comparisons"][name][split])
        for policy in ("majority","base_supported","unanimous"):
            _,scores = evaluate(data,lambda text:combine(text,predictions[text],policy))
            results.setdefault(policy,{})[split] = scores
    return dict(scope="Adaptive development. Shared training data. No human review implied.",
                classifier=base["directory"],input_sha256=base["input_sha256"],
                validation_sha256=base["validation_sha256"],synthetic_sha256=previous["synthetic_sha256"],
                decoders={k:v["crf_sha256"] for k,v in previous["comparisons"].items()},
                comparisons=results,activated=False,test_evaluated=False,holdout_evaluated=False)


if __name__=="__main__":
    report = experiment(local_directory()/"weak")
    save(DOCS/"EVIDENCIA-ACUERDO-TRAMOS.json",report)
    for policy, scores in report["comparisons"].items():
        print(policy,scores["validation"]["metrics"],scores["synthetic"]["metrics"])
