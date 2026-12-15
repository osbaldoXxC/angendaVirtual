"""Synthetic civil transfer and exact role diagnostics outside the training templates."""
from collections import Counter

from .auto_pipeline import check, read, save
from .context_training import DOCS, development
from .corpus5000 import load_package
from .curation import encode
from .intent_probe import key
from .owner_approval import local_directory
from .pilot import digest, read_lines
from .subword_turn import load_predictor, refusal_evidence
from .text_turn import _interpret
from .validation_hybrid import score


def probes(*,short=False):
    """A deterministic diagnostic, never used to train or select a threshold."""
    titles=(("Taller","Cerámica","Audiencia","Recital","Jornada","Capacitación") if short else
            ("Fotografía lunar","Concurso de oratoria","Sesión de ajedrez",
             "Mesa redonda","Congreso de turismo","Encuentro vecinal"))
    for i,title in enumerate(titles):
        for kind in ("date_only","single","range","free_range"):
            text = ("Reserva " if i%2 else "Agéndame ")+("" if short else "una cita titulada “")
            spans = []
            def add(label,value):
                nonlocal text
                spans.append(dict(label=label,start=len(text),end=len(text)+len(value),value=value))
                text+=value
            add("EVENT_TITLE",title)
            interval = kind.endswith("range")
            text+=('' if short else '”')+(' del ' if interval else ' el ')
            add("DATE",f"{i+3} de octubre de 2030")
            if interval:
                text+=" al "
                add("END_DATE",f"{i+5} de octubre de 2030")
                text+=" inclusive"
            text+=" "
            add("EVENT_TYPE","sin hora" if kind=="date_only" else "todo el día")
            if kind=="free_range":
                text+=" "
                add("AVAILABILITY","libre")
            text+=" para "
            add("REASON",("revisar actas","coordinar equipos","definir objetivos")[i%3])
            text+=" en "
            add("LOCATION","centro cultural" if i%2 else "aula principal")
            text+=" modalidad "
            add("MODALITY","presencial" if i%2 else "virtual")
            if i%2:
                text+=" dirección "
                add("ADDRESS",f"avenida Sur {i+30}")
            yield dict(text=text,group="probe-"+kind,entities=spans)


def measure(cases,directory,predict):
    def spans(items):
        return {(e["label"],e["start"],e["end"]) for e in items}
    pairs,good,total,prepared = [],Counter(),Counter(),Counter()
    for row in cases:
        text = row["text"]
        expected = spans(row["entities"])
        prediction = predict(directory,text)
        found = spans(prediction["entities"])
        pairs.append((prediction["intent"]=="CREATE_EVENT",expected,found))
        total.update(label for label,_,_ in expected)
        good.update(label for label,_,_ in expected & found)
        result = _interpret(text,directory,predict)
        if result==dict(status="candidate",candidate=dict(intent="CREATE_EVENT",entities=row["entities"])):
            prepared[row["group"]]+=1
    return dict(raw=score(pairs),roles={k:dict(correct=good[k],total=v) for k,v in total.items()},
                exact_after_rules=sum(prepared.values()),prepared_by_group=dict(prepared))


def diagnostics(root, *, locations=False):
    base = refusal_evidence(DOCS)
    report = read(DOCS/("EVIDENCIA-LUGARES-CIVILES.json" if locations else "EVIDENCIA-CIVIL.json"))
    model = report["development"]
    check(report["baseline_sha256"],base["input_sha256"])
    check(model["validation_sha256"],base["validation_sha256"])
    check(model["training"]["configuration"],base["training"]["configuration"])
    if any(model[k] is not False for k in ("test_evaluated","holdout_evaluated","activated")):
        raise ValueError("Expected a development-only experiment")
    prior,updated = development(root,base),development(root,model)
    check(updated[:len(prior)],prior)
    extra = list(read_lines(root/("development-"+model["input_sha256"][:16]+".jsonl")))[len(prior):]
    check(digest(encode(extra)),report["added_sha256"])
    check(len(extra),report["added"])
    if any(r["split"]!="train" or r["source"]!="synthetic_civil_v1" or
           r["reviewed_by_human"] is not False for r in extra):
        raise ValueError("Unexpected civil family")
    occupied = {key(r.text) for r in updated}|{key(r["text"]) for r in load_package()[0].values()}
    cases = list(probes())
    for case in cases:
        norm = key(case["text"])
        if norm in occupied:
            raise ValueError("Duplicate diagnostic")
        occupied.add(norm)
    scores = {name:measure(cases,*load_predictor(root,m,int8=True))
              for name,m in (("before",base),("after",model))}
    return dict(scope="Synthetic diagnostic only. No training, activation or permission.",
                input_sha256=model["input_sha256"],baseline_sha256=base["input_sha256"],
                probes_sha256=digest(encode(cases)),count=len(cases),comparisons=scores,
                activated=False,test_evaluated=False,holdout_evaluated=False)


if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("--locations",action="store_true")
    args=parser.parse_args()
    report = diagnostics(local_directory()/"weak",locations=args.locations)
    save(DOCS/("EVIDENCIA-TRANSFERENCIA-LUGARES.json" if args.locations else "EVIDENCIA-TRANSFERENCIA-CIVIL.json"),report)
    for name,result in report["comparisons"].items():
        print(name,result["raw"],result["exact_after_rules"],result["roles"]["END_DATE"])
