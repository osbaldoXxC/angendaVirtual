"""Fictitious training families triggered by measured missing slot types."""
from collections import Counter
import re
from string import Formatter

from .curation import checked
from .dictated_creation import literal_clock
from .intent_probe import key
from .pilot import digest


VALUES = {
    "EVENT_TITLE": ("sesión de imprenta","revisión de vitrinas","práctica de debate","prueba de sonido",
                    "reunión de archivo","visita de mantenimiento","clase de cerámica","entrega de láminas"),
    "DATE": ("mañana","pasado mañana","este viernes","el próximo martes","el 12 de enero de 2030",
             "el 7 de mayo de 2029","dentro de tres días","el 20 de julio"),
    "TIME": ("09:00","tres de la tarde","16:10","diez y cuarto de la mañana",
             "08:25","dos y media de la tarde","12:20","ocho de la mañana"),
    "END_TIME": ("09:45","cuatro de la tarde","17:30","once y media de la mañana",
                 "09:35","tres y media de la tarde","13:50","nueve de la mañana"),
    "LOCATION": ("el estudio de radio","la nave principal","la cafetería central","el salón de actos",
                 "la recepción del hotel","el auditorio municipal","la sala de exposiciones","el patio sur"),
    "REASON": ("probar los equipos","revisar el presupuesto","practicar la exposición","ajustar el sonido",
               "ordenar el material","confirmar las medidas","preparar la clase","repartir las tareas"),
}
VALUES["EVENT_REFERENCE"] = tuple("la "+value for value in VALUES["EVENT_TITLE"])
QUOTED = {"COMPLETE_EVENT", "CANCEL_EVENT"}
INTENTS = {"CREATE_EVENT","UPDATE_EVENT","RESCHEDULE_EVENT","QUERY_EVENTS","CHECK_AVAILABILITY"} | QUOTED


def render(intent, pattern, *, legacy_titles=False):
    parts = list(Formatter().parse(pattern))
    roles = [role for _,role,_,_ in parts if role is not None]
    if (intent not in INTENTS or not roles or len(roles)!=len(set(roles)) or
            not set(roles)<=VALUES.keys() or any(spec or conversion for _,_,spec,conversion in parts) or
            ("END_TIME" in roles and "TIME" not in roles) or
            ("EVENT_TITLE" in roles)!=(intent=="CREATE_EVENT" or intent in QUOTED) or
            (intent in QUOTED and roles != ["EVENT_TITLE"]) or
            (intent in ("UPDATE_EVENT","RESCHEDULE_EVENT") and "EVENT_REFERENCE" not in roles)):
        raise ValueError("Invalid slot template")
    skeleton = " ".join(chunk for literal,role,_,_ in parts
                        for chunk in (key(literal),"*" if role else "") if chunk)
    if not skeleton.replace("*","").strip():
        raise ValueError("Empty slot template")
    family = "slot-"+digest(skeleton.encode())[:20]
    detector = re.compile(" ".join(r".+?" if t=="*" else re.escape(t) for t in skeleton.split()))
    reference = intent in QUOTED and not legacy_titles
    source = "synthetic-reference-es-v2" if reference else "synthetic-slots-es-v1"
    annotation_method = "typed-reference-template" if reference else "typed-template"
    rows = []
    for i in range(len(VALUES["DATE"])):
        text, entities = "", []
        for literal,role,_,_ in parts:
            text += literal
            if not role:
                continue
            value = VALUES[role][i]
            if role=="DATE" and value.startswith("el "):
                text += "el "
                value = value[3:]
            entities.append(dict(label=role,value=value,start=len(text),end=len(text)+len(value)))
            text += value
        if intent in QUOTED:
            from .quoted_reference import CANCEL, COMPLETE
            match = (CANCEL if intent=="CANCEL_EVENT" else COMPLETE).fullmatch(text)
            if not match or (match[1] or match[2] or match[3]) != entities[0]["value"]:
                raise ValueError("Expected an exact quoted appointment title")
            if reference:
                entities[0]["label"] = "EVENT_REFERENCE"
        if "END_TIME" in roles and not literal_clock(VALUES["TIME"][i])<literal_clock(VALUES["END_TIME"][i]):
            raise ValueError("Contradictory time interval")
        rows.append(checked(dict(id=family+"-"+str(i),group=family,split="train",text=text,
                                 text_sha256=digest(text.encode()),intent=intent,entities=entities,
                                 source=source,pattern_sha256=digest(pattern.encode()),
                                 annotation_method=annotation_method,reviewed_by_human=False)))
    return detector, rows


def generate(patterns, guards, missing, *, legacy_titles=False):
    occupied = {key(r["text"]) for r in guards}
    groups = {r.get("group") for r in guards}
    ids = {r.get("id") for r in guards}
    targets = {k for k,n in missing.items() if k in VALUES and type(n) is int and n>0}
    added, detectors, skipped = [], [], Counter()
    for intent, pattern in patterns:
        detector, rows = render(intent, pattern, legacy_titles=legacy_titles)
        if not targets.intersection(e["label"] for e in rows[0]["entities"]):
            continue
        texts = {key(r["text"]) for r in rows}
        if (groups.intersection(r["group"] for r in rows) or ids.intersection(r["id"] for r in rows)
                or len(texts)!=len(rows) or occupied.intersection(texts)
                or any(detector.fullmatch(text) for text in occupied)
                or any(previous.fullmatch(text) for previous in detectors for text in texts)):
            skipped[intent]+=1
            continue
        detectors.append(detector)
        groups.add(rows[0]["group"])
        ids.update(r["id"] for r in rows)
        occupied.update(texts)
        added.extend(rows)
    return added,dict(skipped)
