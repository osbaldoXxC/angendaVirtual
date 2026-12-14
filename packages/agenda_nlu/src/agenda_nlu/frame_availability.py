"""Train-only availability corrections and isolated synthetic queries."""
import json
import re

from .curation import checked
from .frame_data import _add_families, _development, _digest

VERSION = "frame-availability-es-v1"
# This original weak family has one unambiguous predicate and a date tail.
_REPAIR = re.compile(r"Revisa si estoy (?P<availability>disponible|ocupado|ocupada) para (?:mañana|pasado mañana|el [0-9]{1,2} de [a-záéíóúñ]+ de [0-9]{4})", re.IGNORECASE)
_FAMILIES = (
    ("CHECK_AVAILABILITY", "Comprueba si estoy {AVAILABILITY} el {WEEKDAY} a las {TIME}", {"AVAILABILITY": ("disponible", "ocupada", "disponible", "ocupado"), "WEEKDAY": ("lunes", "martes", "miércoles", "jueves"), "TIME": ("08:15", "11:20", "14:35", "17:45")}),
    ("CHECK_AVAILABILITY", "¿A las {TIME} del {WEEKDAY} estaré {AVAILABILITY}?", {"AVAILABILITY": ("ocupado", "disponible", "ocupada", "disponible"), "WEEKDAY": ("lunes", "martes", "miércoles", "jueves"), "TIME": ("09:10", "10:25", "15:30", "18:40")}),
    ("CHECK_AVAILABILITY", "Verifica para {DATE} si estoy {AVAILABILITY} a las {TIME}", {"AVAILABILITY": ("disponible", "ocupado", "disponible", "ocupada"), "DATE": ("mañana", "pasado mañana", "18 de abril de 2029", "23 de mayo de 2029"), "TIME": ("08:30", "12:15", "16:40", "19:05")}),
    ("CHECK_AVAILABILITY", "¿Quedo {AVAILABILITY} para el {DATE} a las {TIME}?", {"AVAILABILITY": ("ocupada", "disponible", "ocupado", "disponible"), "DATE": ("14 de febrero de 2029", "25 de marzo de 2029", "9 de junio de 2029", "12 de julio de 2029"), "TIME": ("07:25", "10:45", "15:10", "18:55")}),
    ("CHECK_AVAILABILITY", "Dime si estaré {AVAILABILITY} el {WEEKDAY}", {"AVAILABILITY": ("disponible", "ocupado", "disponible", "ocupada"), "WEEKDAY": ("lunes", "martes", "miércoles", "jueves")}),
    ("CHECK_AVAILABILITY", "Consulta a las {TIME} si estaré {AVAILABILITY} para {DATE}", {"AVAILABILITY": ("ocupado", "disponible", "ocupada", "disponible"), "DATE": ("mañana", "pasado mañana", "18 de abril de 2029", "23 de mayo de 2029"), "TIME": ("09:20", "11:35", "14:50", "17:05")}),
)


def extend_availability(rows, protected):
    """Repair only a known weak source family and append isolated examples."""
    output = _development(rows, protected)
    repaired = 0
    for row in output:
        if (row["split"] != "train" or row.get("source") != "synthetic-family-repair-es-v1"
                or row.get("reviewed_by_human") is not False or row.get("intent") != "CHECK_AVAILABILITY"
                or any(e["label"] == "AVAILABILITY" for e in row["entities"])):
            continue
        match = _REPAIR.fullmatch(row["text"])
        if not match:
            continue
        start, end = match.span("availability")
        if any(start < e["end"] and e["start"] < end for e in row["entities"]):
            continue
        previous = json.dumps(row["entities"], ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        row["entities"].append(dict(label="AVAILABILITY", start=start, end=end, value=match["availability"]))
        row["entities"].sort(key=lambda e: (e["start"], e["end"]))
        row["availability_repair"] = dict(version=VERSION, rule="explicit-availability-query-v1", prior_entities_sha256=_digest(previous))
        checked(row)
        repaired += 1
    counts, skipped = _add_families(output, protected, _FAMILIES, source=VERSION)
    return output, dict(version=VERSION, repaired=repaired, generated=sum(counts.values()),
                        skipped_families=skipped, generated_by_intent=dict(sorted(counts.items())))
