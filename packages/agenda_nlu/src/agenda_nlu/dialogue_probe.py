"""Measure dialogue intent transfer on synthetic development wording, without changing thresholds."""
from collections import Counter
import json

from .auto_pipeline import check,read,save
from .context_training import DOCS,development
from .corpus5000 import load_package
from .curation import encode
from .dialogue_corrections import METHOD
from .intent_probe import key
from .owner_approval import local_directory
from .pilot import digest,read_lines
from .subword_turn import load_predictor,refusal_evidence

CONTROLS = {
    "PROVIDE_INFORMATION": [
        "El motivo es revisar la contabilidad",
        "El motivo de la cita es verificar los planos",
        "El motivo pendiente es organizar el archivo",
        "Faltó el motivo, es revisar informes",
        "La razón de la cita es preparar la exposición",
        "El lugar es la sala de juntas",
        "El lugar de la cita es el aula central",
        "Será en la oficina del segundo piso",
        "El lugar pendiente es la biblioteca municipal",
        "La dirección es avenida de las Flores 109",
        "El lugar es recepción y la dirección es calle Norte 64",
        "La dirección de la cita es calle Sur 28"
    ],
    "REJECT_ACTION": [
        "Descarta la propuesta de mi sesión semanal",
        "Cancela esa propuesta, conserva mi cita",
        "No quiero continuar con la propuesta de la cita",
        "No acepto el cambio propuesto",
        "Rechazo la propuesta para la junta comercial",
        "Mejor descarta la propuesta de reunión",
        "No, descarta ese borrador de cita",
        "Olvida la propuesta de reprogramación",
        "Anula la propuesta que preparaste",
        "No confirmes esa propuesta",
        "Retira la propuesta anterior",
        "Cancela lo que ibas a proponer"
    ],
    "CANCEL_EVENT": [
        "Cancela la cita «Archivo»",
        "Cancela mi reunión «Exposición»",
        "Cancela la cita «Propuesta semanal»",
        "Cancela la cita titulada «Cancelar la propuesta»",
        "Cancela mi cita «Propuesta del comité»",
        "Quiero cancelar la cita del martes"
    ]
}


def diagnostics(root):
    previous = refusal_evidence(DOCS)
    results = read(DOCS/"EVIDENCIA-DIALOGO-LITERAL.json")
    model = results["development"]
    check(results["baseline_sha256"],previous["input_sha256"])
    check(results["annotation_method"],METHOD)
    check(model["validation_sha256"],previous["validation_sha256"])
    check(model["training"]["configuration"],previous["training"]["configuration"])
    for k in ("activated","holdout_evaluated","test_evaluated"):
        if model[k] is not False:
            raise ValueError("Expected an isolated development version")
    prior,updated = development(root,previous),development(root,model)
    check(updated[:len(prior)],prior)
    data = list(read_lines(root/("development-"+model["input_sha256"][:16]+".jsonl")))
    extra = data[len(prior):]
    check(results["added_sha256"],digest(encode(extra)))
    check(len(extra),results["added"])
    if any(r["split"]!="train" or r.get("requires_context") is not True or
           r.get("reviewed_by_human") is not False or r["annotation_method"]!=METHOD for r in extra):
        raise ValueError("Invalid dialogue additions")
    occupied = {key(r.text) for r in updated}|{key(r["text"]) for r in load_package()[0].values()}
    probes = []
    for name,items in CONTROLS.items():
        for text in items:
            if key(text) not in occupied:
                probes.append((name,text))
                occupied.add(key(text))
    labels = Counter(name for name,_ in probes)
    check(set(labels),set(CONTROLS))
    comparisons = {}
    for variant,evidence in (("before",previous),("after",model)):
        directory,infer = load_predictor(root,evidence,int8=True)
        counts = {name:Counter() for name in labels}
        for intent,text in probes:
            result = infer(directory,text)
            counts[intent][result["intent"]]+=1
        comparisons[variant] = dict(correct=sum(counts[name][name] for name in labels),by_intent=counts,
                                    rejected_as_cancel=counts["REJECT_ACTION"]["CANCEL_EVENT"])
    return dict(scope="Synthetic diagnostic only. No dialogue links, approvals or mutation.",
                input_sha256=model["input_sha256"],baseline_sha256=previous["input_sha256"],
                probes_sha256=digest(json.dumps(probes,ensure_ascii=False).encode()),
                labels=labels,comparisons=comparisons,activated=False,test_evaluated=False,holdout_evaluated=False)


if __name__=="__main__":
    report = diagnostics(local_directory()/"weak")
    save(DOCS/"EVIDENCIA-TRANSFERENCIA-DIALOGO.json",report)
    print(report["comparisons"])
