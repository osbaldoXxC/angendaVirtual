"""Recover literal answers and proposal rejections without assigning a target or authority."""
from collections import Counter
from hashlib import sha256
import re

from .curation import checked
from .scope_policy import rejects_request

METHOD = "dialogue-answer-es-v1"
_PHRASE = r"[a-záéíóúñü]+(?: [a-záéíóúñü]+){0,10}"
_UNSAFE = re.compile(r"\b(?:no|nunca|sin|quizá|quizás|o|y|mejor|luego|después|también|cancela|"
                     r"elimina|borra|crea|compra|envía|ejecuta|confirma|aprueba|asigna|corrige|cambia|"
                     r"mueve|rechaza|agenda|completa|reprograma|comparte|privada|pública|modalidad|"
                     r"hoy|mañana|ayer|para|si|salvo|excepto|pero)\b",re.I)
_RULES = {
    "dialogo_confirmacion:02":("REJECT_ACTION",re.compile(
        rf"No, cancela la propuesta que acabas de preparar para (?P<EVENT_REFERENCE>{_PHRASE})\.")),
    "dialogo_confirmacion:03":("PROVIDE_INFORMATION",re.compile(
        rf"El lugar que faltaba es (?P<LOCATION>{_PHRASE}), dirección "
        r"(?P<ADDRESS>calle (?:del|de la|de los|de las) [A-ZÁÉÍÓÚÑ][a-záéíóúñü]+ [1-9][0-9]{0,3})\.")),
    "dialogo_confirmacion:07":("PROVIDE_INFORMATION",re.compile(
        rf"El motivo que faltaba es (?P<REASON>{_PHRASE})\.")),
}


def recover(row,assignment,vote):
    provenance = vote.get("provenance",{})
    family = provenance.get("template_family")
    if family not in _RULES or assignment.get("split")!="train" or vote.get("split")!="train":
        return None
    intent,pattern = _RULES[family]
    identity,text = row["id"],row["text"]
    sha = sha256(text.encode()).hexdigest()
    rejection = intent=="REJECT_ACTION"
    if (not assignment.get("group") or assignment["group"]!=vote.get("group") or
            identity!=provenance.get("id") or identity!=vote.get("id") or
            provenance.get("split_group")!=family or provenance.get("source")!="synthetic_template_v2" or
            row["scenario_group"]!="dialogo_confirmacion" or provenance.get("scenario_group")!=row["scenario_group"] or
            sha!=assignment.get("text_sha256") or sha!=provenance.get("text_sha256") or
            vote.get("reviewed_by_human") is not False or vote.get("votes",{}).get("template")!=intent or
            vote["votes"].get("rules")!=(["CANCEL_EVENT"] if rejection else []) or
            vote.get("issues")!=(["conflicting_votes"] if rejection else ["template_only"]) or
            vote.get("flags")!=([] if rejection else ["ambiguous"]) or rejects_request(text)):
        return None
    match = pattern.fullmatch(text)
    if not match or any(_UNSAFE.search(value) for value in match.groups()):
        return None
    if family.endswith(":07") and not re.match(r"^[a-záéíóúñü]+(?:ar|er|ir) ",match["REASON"]):
        return None
    entities = [dict(label=label,value=value,start=match.start(label),end=match.end(label))
                for label,value in match.groupdict().items()]
    # A disagreement about the operation can be resolved by the literal object
    # "propuesta". Do not silently override any conflicting span.
    for entry in vote.get("entities",[]):
        if entry.get("action")!=0 or {k:v for k,v in entry.items() if k!="action"} not in entities:
            return None
    return checked(dict(id=identity,text=text,text_sha256=sha,split="train",intent=intent,
                        group=assignment["group"],entities=entities,source=provenance["source"],
                        annotation_method=METHOD,provenance=dict(provenance),reviewed_by_human=False,
                        requires_context=True))


def additions(rows,index,weak,original,blocked):
    seen = {r["id"] for r in original}|set(blocked)
    occupied = {" ".join(r["text"].casefold().split()) for r in original}
    reserved = {index[k]["group"] for k in index if index[k]["split"]!="train"}
    output,skipped = [],Counter()
    for key,row in rows.items():
        if key in seen or index[key]["split"]!="train":
            continue
        family = weak[key]["provenance"]["template_family"]
        if family not in _RULES:
            continue
        normalized = " ".join(row["text"].casefold().split())
        item = recover(row,index[key],weak[key])
        if not item or normalized in occupied or item["group"] in reserved:
            skipped[family]+=1
            continue
        occupied.add(normalized)
        output.append(item)
    return output,dict(skipped)
