"""Invented, unofficial entity diagnostics; never training or evaluation data.

Spans are literal mentions, not normalized dates, resolved event IDs or human labels.
Guard inputs must cover any data against which independence is required.
"""
import re
from unicodedata import normalize

from .curation import checked
from .weak_labels import CATALOG


# Each value occurs once in its sentence; punctuation is deliberately outside spans.
CASES = (
    ("CREATE_EVENT", "Reserva revisión de brújulas para pasado mañana a las ocho en el taller azul.", (("EVENT_TITLE", "revisión de brújulas"), ("DATE", "pasado mañana"), ("TIME", "ocho"), ("LOCATION", "el taller azul"))),
    ("CREATE_EVENT", "Apunta ensayo de cometas el 17 de agosto a las 14:20 en la terraza norte.", (("EVENT_TITLE", "ensayo de cometas"), ("DATE", "17 de agosto"), ("TIME", "14:20"), ("LOCATION", "la terraza norte"))),
    ("CREATE_EVENT", "Para el próximo jueves crea inventario de faroles a mediodía en el almacén violeta.", (("DATE", "próximo jueves"), ("EVENT_TITLE", "inventario de faroles"), ("TIME", "mediodía"), ("LOCATION", "el almacén violeta"))),
    ("CREATE_EVENT", "Quisiera agendar taller de mapas este sábado a las seis y media en el aula naranja.", (("EVENT_TITLE", "taller de mapas"), ("DATE", "este sábado"), ("TIME", "seis y media"), ("LOCATION", "el aula naranja"))),
    ("CREATE_EVENT", "Añade a mi agenda la sesión catálogo de piedras el lunes entrante a las 11:15.", (("EVENT_TITLE", "catálogo de piedras"), ("DATE", "lunes entrante"), ("TIME", "11:15"))),
    ("CREATE_EVENT", "Organiza muestra de abanicos el 23 de noviembre en la sala lunar.", (("EVENT_TITLE", "muestra de abanicos"), ("DATE", "23 de noviembre"), ("LOCATION", "la sala lunar"))),
    ("UPDATE_EVENT", "Cambia el lugar de la cita de brújulas a la galería verde.", (("EVENT_REFERENCE", "la cita de brújulas"), ("LOCATION", "la galería verde"))),
    ("UPDATE_EVENT", "En mi reunión sobre cometas corrige el sitio por el patio circular.", (("EVENT_REFERENCE", "mi reunión sobre cometas"), ("LOCATION", "el patio circular"))),
    ("UPDATE_EVENT", "Modifica la ubicación del ensayo de faroles: ahora será en el salón coral.", (("EVENT_REFERENCE", "ensayo de faroles"), ("LOCATION", "el salón coral"))),
    ("UPDATE_EVENT", "Para la sesión de mapas pon como lugar la biblioteca ovalada.", (("EVENT_REFERENCE", "la sesión de mapas"), ("LOCATION", "la biblioteca ovalada"))),
    ("RESCHEDULE_EVENT", "Pasa la revisión de piedras al viernes próximo a las 16:40.", (("EVENT_REFERENCE", "la revisión de piedras"), ("DATE", "viernes próximo"), ("TIME", "16:40"))),
    ("RESCHEDULE_EVENT", "Aplaza mi muestra de abanicos hasta el 9 de enero a las nueve.", (("EVENT_REFERENCE", "mi muestra de abanicos"), ("DATE", "9 de enero"), ("TIME", "nueve"))),
    ("QUERY_EVENTS", "Busca la cita de los relojes de arena para mañana.", (("EVENT_REFERENCE", "la cita de los relojes de arena"), ("DATE", "mañana"))),
    ("QUERY_EVENTS", "¿Cuándo es mi encuentro de mosaicos del martes pasado?", (("EVENT_REFERENCE", "mi encuentro de mosaicos"), ("DATE", "martes pasado"))),
    ("QUERY_EVENTS", "Muéstrame la reunión de prismas prevista para el 12 de febrero.", (("EVENT_REFERENCE", "la reunión de prismas"), ("DATE", "12 de febrero"))),
    ("QUERY_EVENTS", "¿Dónde figura la sesión de cerámica de las 10:30?", (("EVENT_REFERENCE", "la sesión de cerámica"), ("TIME", "10:30"))),
    ("QUERY_EVENTS", "Quiero ver el evento de acuarelas en la sala turquesa.", (("EVENT_REFERENCE", "el evento de acuarelas"), ("LOCATION", "la sala turquesa"))),
    ("QUERY_EVENTS", "Localiza mi cita de encuadernación para dentro de dos semanas.", (("EVENT_REFERENCE", "mi cita de encuadernación"), ("DATE", "dentro de dos semanas"))),
    ("CHECK_AVAILABILITY", "¿Estoy libre pasado mañana a las 13:45?", (("DATE", "pasado mañana"), ("TIME", "13:45"))),
    ("CHECK_AVAILABILITY", "Comprueba si tengo espacio el siguiente miércoles al mediodía.", (("DATE", "siguiente miércoles"), ("TIME", "mediodía"))),
    ("CHECK_AVAILABILITY", "¿Hay hueco el 28 de abril entre las 8:00 y las 9:30?", (("DATE", "28 de abril"), ("TIME", "8:00"), ("END_TIME", "9:30"))),
    ("CHECK_AVAILABILITY", "Revisa mi disponibilidad para este domingo a las siete de la tarde.", (("DATE", "este domingo"), ("TIME", "siete de la tarde"))),
    ("CHECK_AVAILABILITY", "¿Puedo disponer de las 15:10 el lunes que viene?", (("TIME", "15:10"), ("DATE", "lunes que viene"))),
    ("CHECK_AVAILABILITY", "Dime si queda tiempo libre el último día de septiembre.", (("DATE", "último día de septiembre"),)),
)


def _key(text):
    return " ".join(re.findall(r"\w+", normalize("NFKC", text).casefold()))


def probes(guards):
    """Build fresh validated records, rejecting normalized collisions and duplicates."""
    occupied = {_key(row["text"]) for row in guards}
    records = []
    for intent, text, mentions in CASES:
        canonical = _key(text)
        if not canonical or canonical in occupied:
            raise ValueError("Synthetic probe duplicates a guarded utterance or another probe")
        occupied.add(canonical)
        if intent not in CATALOG["intents"]:
            raise ValueError("Unknown probe intent")
        entities = []
        for label, value in mentions:
            if label not in CATALOG["entities"] or not value or text.count(value) != 1:
                raise ValueError("Unknown label or non-unique literal span")
            start = text.index(value)
            entities.append(dict(label=label, start=start, end=start + len(value), value=value))
        entities.sort(key=lambda entity: entity["start"])
        row = dict(text=text, intent=intent, entities=entities)
        checked(dict(row, split="validation"))
        records.append(row)
    return records
