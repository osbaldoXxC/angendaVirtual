"""Train-only weak repairs and grouped conversational Spanish templates."""
from collections import Counter
import json
import re

from .curation import checked
from .frame_data import _add_families, _development, _digest

VERSION = "colloquial-data-es-mx-v1"
_RULES = (
    ("update-virtual-reference", "UPDATE_EVENT", re.compile(r"^Actualiza (?P<ref>.+?) del (?P<date>\d{1,2} de [a-záéíóúñ]+ de \d{4}): ahora es virtual, enlace https://example\.com/sala-\d+\.$")),
    ("query-reminder-reference", "QUERY_EVENTS", re.compile(r"^Consulta qué recordatorios tengo para (?P<ref>.+?) del (?P<date>\d{1,2} de [a-záéíóúñ]+ de \d{4}), no los cambies\.$")),
    ("query-responsible-reference", "QUERY_EVENTS", re.compile(r"^¿Quién está a cargo de (?P<ref>.+?) el (?P<date>\d{1,2} de [a-záéíóúñ]+ de \d{4})\? Muéstrame los responsables autorizados\.$")),
)

_REFS = ("mi consulta de nutrición", "la junta del edificio", "mi visita al dentista", "la entrevista de prácticas")
_TITLES = ("revisión de plantas", "entrega de carpetas", "taller de bordado", "reunión de vecinos")
_DATES = ("lunes próximo", "martes entrante", "miércoles siguiente", "jueves próximo")
_TIMES = ("08:15", "10:30", "15:45", "18:20")
_PLACES = ("la sala azul", "el salón norte", "la biblioteca", "el aula verde")

# Each surface pattern is a single group; slots use aligned, fictitious values.
_SPECS = (
    ("QUERY_EVENTS", "¿A qué hora tengo {EVENT_REFERENCE}?", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "Oye, ¿cuándo es {EVENT_REFERENCE}?", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "Enséñame {EVENT_REFERENCE}, porfa", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "Busca {EVENT_REFERENCE} en mi agenda", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "¿Dónde quedó {EVENT_REFERENCE}?", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "Quiero ver {EVENT_REFERENCE} del {DATE}", ("EVENT_REFERENCE", "DATE")),
    ("QUERY_EVENTS", "¿Sigue en pie {EVENT_REFERENCE} el {DATE}?", ("EVENT_REFERENCE", "DATE")),
    ("QUERY_EVENTS", "Dime los datos de {EVENT_REFERENCE}", ("EVENT_REFERENCE",)),
    ("UPDATE_EVENT", "Oye, cambia el lugar de {EVENT_REFERENCE} a {LOCATION}", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "Pon {EVENT_REFERENCE} en {LOCATION}, porfa", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "Para {EVENT_REFERENCE}, mejor usa {LOCATION} como lugar", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "Cámbiale el lugar a {EVENT_REFERENCE}: {LOCATION}", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "A {EVENT_REFERENCE} ponle de lugar {LOCATION}", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "La hora final de {EVENT_REFERENCE} será {END_TIME}", ("EVENT_REFERENCE", "END_TIME")),
    ("RESCHEDULE_EVENT", "Pasa {EVENT_REFERENCE} al {DATE} a las {TIME}", ("EVENT_REFERENCE", "DATE", "TIME")),
    ("RESCHEDULE_EVENT", "Mejor mueve {EVENT_REFERENCE} para el {DATE} a las {TIME}", ("EVENT_REFERENCE", "DATE", "TIME")),
    ("RESCHEDULE_EVENT", "¿Me recorres {EVENT_REFERENCE} al {DATE} a las {TIME}?", ("EVENT_REFERENCE", "DATE", "TIME")),
    ("RESCHEDULE_EVENT", "Cambia {EVENT_REFERENCE} al {DATE}, a las {TIME}", ("EVENT_REFERENCE", "DATE", "TIME")),
    ("CANCEL_EVENT", "Cancela {EVENT_REFERENCE}, porfa", ("EVENT_REFERENCE",)),
    ("CANCEL_EVENT", "Ya no va {EVENT_REFERENCE}; cancélala", ("EVENT_REFERENCE",)),
    ("CREATE_EVENT", "Apúntame {EVENT_TITLE} el {DATE} a las {TIME}", ("EVENT_TITLE", "DATE", "TIME")),
    ("CREATE_EVENT", "Oye, agenda {EVENT_TITLE} para el {DATE} a las {TIME}", ("EVENT_TITLE", "DATE", "TIME")),
    ("CREATE_EVENT", "Pon en mi agenda {EVENT_TITLE} el {DATE} a las {TIME}", ("EVENT_TITLE", "DATE", "TIME")),
    ("CREATE_EVENT", "Hazme una cita: {EVENT_TITLE}, el {DATE} a las {TIME}", ("EVENT_TITLE", "DATE", "TIME")),
    ("CREATE_EVENT", "Aparta {EVENT_TITLE} para el {DATE} en {LOCATION}", ("EVENT_TITLE", "DATE", "LOCATION")),
    ("CREATE_EVENT", "Anota {EVENT_TITLE} de {TIME} a {END_TIME}", ("EVENT_TITLE", "TIME", "END_TIME")),
    ("CREATE_EVENT", "Registra {EVENT_TITLE} desde las {TIME} hasta las {END_TIME}", ("EVENT_TITLE", "TIME", "END_TIME")),
    ("CREATE_EVENT", "Agenda {EVENT_TITLE}, de {TIME} a {END_TIME}, porfa", ("EVENT_TITLE", "TIME", "END_TIME")),
    ("PROVIDE_INFORMATION", "Como a las {TIME}", ("TIME",)),
    ("PROVIDE_INFORMATION", "A las {TIME}, porfa", ("TIME",)),
    ("PROVIDE_INFORMATION", "Me late a las {TIME}", ("TIME",)),
    ("PROVIDE_INFORMATION", "Mejor a las {TIME}", ("TIME",)),
    ("PROVIDE_INFORMATION", "El {DATE}, por favor", ("DATE",)),
    ("PROVIDE_INFORMATION", "En {LOCATION}, porfa", ("LOCATION",)),
    ("PROVIDE_INFORMATION", "Que sea en {LOCATION}", ("LOCATION",)),
    ("PROVIDE_INFORMATION", "Hasta las {END_TIME}", ("END_TIME",)),
    ("QUERY_EVENTS", "¿A qué hora empieza {EVENT_REFERENCE}?", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "¿A qué hora acaba {EVENT_REFERENCE}?", ("EVENT_REFERENCE",)),
    ("UPDATE_EVENT", "Cambia el sitio de {EVENT_REFERENCE} por {LOCATION}", ("EVENT_REFERENCE", "LOCATION")),
    ("CREATE_EVENT", "Ponme {EVENT_TITLE} el {DATE} en {LOCATION}", ("EVENT_TITLE", "DATE", "LOCATION")),
)
_VALUES = {"EVENT_REFERENCE": _REFS, "EVENT_TITLE": _TITLES, "DATE": _DATES,
           "TIME": _TIMES, "END_TIME": ("09:15", "11:30", "16:45", "19:20"), "LOCATION": _PLACES}
_FAMILIES = tuple((intent, pattern, {field: _VALUES[field] for field in fields})
                  for intent, pattern, fields in _SPECS)


def expand(rows, protected):
    """Copy development rows, repair explicit weak omissions, and add guarded families."""
    output = _development(rows, protected)
    repairs = Counter()
    for row in output:
        if (row["split"] != "train" or row.get("source") != "curated-es-v2/agreement"
                or row.get("reviewed_by_human") is not False
                or any(e["label"] == "EVENT_REFERENCE" for e in row["entities"])):
            continue
        for name, intent, pattern in _RULES:
            if row.get("intent") != intent:
                continue
            match = pattern.fullmatch(row["text"])
            if not match or not any(e["label"] == "DATE" and e["value"] == match["date"] for e in row["entities"]):
                continue
            start, end = match.span("ref")
            if any(start < e["end"] and e["start"] < end for e in row["entities"]):
                continue
            prior = json.dumps(row["entities"], ensure_ascii=False, sort_keys=True, separators=(",", ":"))
            row["entities"].append(dict(label="EVENT_REFERENCE", start=start, end=end, value=match["ref"]))
            row["entities"].sort(key=lambda e: (e["start"], e["end"]))
            row["colloquial_repair"] = dict(version=VERSION, rule=name, prior_entities_sha256=_digest(prior))
            checked(row)
            repairs[name] += 1
            break
    counts, skipped = _add_families(output, protected, _FAMILIES, source=VERSION)
    for row in output:
        if row.get("source") == VERSION and row["intent"] == "PROVIDE_INFORMATION":
            row.update(annotation_method="typed-dialogue-template-v1", requires_context=True)
    return output, dict(version=VERSION, repaired=sum(repairs.values()),
                        repairs_by_rule=dict(sorted(repairs.items())), generated=sum(counts.values()),
                        skipped_families=skipped, generated_by_intent=dict(sorted(counts.items())))
