"""Add train-only role-complete families after a development recall shortfall."""
from collections import Counter
from string import Formatter
import re

from .curation import checked
from .intent_probe import key
from .pilot import digest
from .scope_policy import rejects_request
from .semantic_catalog import load_catalog

SOURCE = "synthetic-family-repair-es-v1"
VALUES = {
    "EVENT_REFERENCE": ("la consulta de ortodoncia", "la junta de logística", "la cita de fisioterapia",
                        "la asamblea de vecinos", "la reunión de becas"),
    "REQUEST_REFERENCE": ("mi solicitud de cambio para la consulta de ortodoncia",
                          "mi solicitud de cambio de la reunión técnica",
                          "mi petición de cambio para la entrevista",
                          "mi solicitud de modificación de la cita de laboratorio",
                          "mi petición de cambio para la sesión de fotografía"),
    "ASSIGNEE": ("Sofía", "Marcos", "Raúl", "Adriana", "Nicolás"),
    "DATE": ("mañana", "pasado mañana", "el 17 de julio de 2029", "el 20 de enero de 2030", "el 4 de abril de 2029"),
    "COMMENT": ("llevaré los recibos", "ya tengo los resultados", "llevaré una copia",
                "voy a presentar el informe", "faltan las firmas"),
    "CHANGE": ("cambiar el lugar a la sala verde", "corregir el título a revisión de gastos",
               "cambiar el motivo a revisión del presupuesto", "cambiar el lugar al salón principal",
               "actualizar el título a próxima consulta"),
    "TIME": ("15:30", "18:20", "14:00", "09:30", "11:45"),
}


def deficits(metrics):
    """Development heuristic only; it never authorizes an operation or promotion."""
    if set(metrics) != set(load_catalog()["intents"]):
        raise ValueError("Incomplete coverage metrics")
    result = []
    for intent, score in metrics.items():
        hits, n = score["correct"], score["support"]
        if type(hits) is not int or type(n) is not int or not 0 <= hits <= n:
            raise ValueError("Invalid intent coverage")
        if not n or 5 * hits < 3 * n:
            result.append(intent)
    return sorted(result)


def render(intent, pattern, catalog):
    pieces = list(Formatter().parse(pattern))
    roles = [field for _,field,_,_ in pieces if field is not None]
    if (not pattern.strip() or len(set(roles)) != len(roles) or
            any(spec or conversion for _,_,spec,conversion in pieces) or
            not set(roles) <= VALUES.keys() or len(roles)>3 or
            not set(catalog["intents"][intent]["required"]) <= set(roles) or
            (intent == "OUT_OF_SCOPE" and roles)):
        raise ValueError("Unexpected template roles")
    shape = " ".join(" ".join(filter(None, (key(literal), "*" if field else "")))
                     for literal, field, _, _ in pieces).strip()
    if not shape.replace("*", "").strip():
        raise ValueError("No lexical context")
    group = "coverage-" + digest(shape.encode())[:20]
    matcher = re.compile(" ".join(".+?" if part=="*" else re.escape(part) for part in shape.split()))
    rows = []
    for i in range(5 if roles else 1):
        text, entities = "", []
        for literal, field, _, _ in pieces:
            text += literal
            if field:
                value = VALUES[field][i]
                entities.append(dict(label=field, start=len(text), end=len(text)+len(value), value=value))
                text += value
        if len(text)>512 or text.strip()!=text or not matcher.fullmatch(key(text)):
            raise ValueError("Invalid generated command")
        if intent=="OUT_OF_SCOPE" and not rejects_request(text):
            raise ValueError("Unverified rejection pattern")
        sha = digest(text.encode())
        rows.append(checked(dict(id=group+"-"+str(i), group=group, text=text, text_sha256=sha, intent=intent,
                                 split="train", entities=entities, source=SOURCE, reviewed_by_human=False,
                                 annotation_method="typed-template", pattern_sha256=digest(pattern.encode()))))
    return matcher, rows


def generate(patterns, targets, guards):
    """Reject the whole generated family on any collision, including unseen slot values."""
    catalog = load_catalog()
    occupied = {key(row["text"]) for row in guards}
    groups = {row.get("group") for row in guards}
    ids = {row.get("id") for row in guards}
    families, skipped, output = [], Counter(), []
    for intent, pattern in patterns:
        if intent not in targets:
            continue
        matcher, rows = render(intent, pattern, catalog)
        forms = {key(row["text"]) for row in rows}
        if (len(forms)!=len(rows) or rows[0]["group"] in groups or any(r["id"] in ids for r in rows)
                or any(matcher.fullmatch(text) for text in occupied)
                or any(prior.fullmatch(text) for prior in families for text in forms)):
            skipped[intent] += 1
            continue
        output.extend(rows)
        occupied.update(forms)
        groups.add(rows[0]["group"])
        ids.update(r["id"] for r in rows)
        families.append(matcher)
    return output, dict(sorted(skipped.items()))
