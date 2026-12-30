"""Conservative, train-only title completion from existing weak annotations."""
from collections import Counter
import json
import re

from .curation import checked
from .frame_data import _development, _digest

VERSION = "title-repair-es-v1"
_GENERIC = frozenset({"cita", "evento", "actividad", "reunión", "junta"})
# These anchored shapes delimit the complete title before a date or attribute.
_SHAPES = (
    ("pon-before-date", re.compile(r"^Pon (?P<title>.+?) el \d{1,2} de [a-záéíóúñ]+(?: de \d{4})? a las ")),
    ("pon-annual", re.compile(r"^Pon (?P<title>.+?) una vez al año el \d{1,2} de [a-záéíóúñ]+,")),
    ("annual-pon", re.compile(r"^Cada \d{1,2} de [a-záéíóúñ]+ desde \d{4} pon (?P<title>.+?), de todo el día,")),
    ("remote", re.compile(r"^Programa (?P<title>.+?) por videollamada el \d{1,2} de [a-záéíóúñ]+ de \d{4} a las ")),
    ("phone", re.compile(r"^Crea (?P<title>.+?) telefónica el [a-záéíóúñ]+ que viene a las ")),
    ("private", re.compile(r"^Aparta \d{1,2}:\d{2} del \d{1,2} de [a-záéíóúñ]+ de \d{4} por (?P<title>.+?), que los demás solo vean ocupado\.")),
    ("undefined-time", re.compile(r"^Necesito pasar por [^,]+, pon (?P<title>.+?) sin hora definida\.$")),
    ("duration-person", re.compile(r"^Aparta [^,]+ desde las [^,]+ del \d{1,2} de [a-záéíóúñ]+ de \d{4} para (?P<title>.+?) con \w+\.$")),
    ("calendar", re.compile(r"^Anótame (?P<title>.+?) en el calendario del trabajo: ")),
    ("reason", re.compile(r"^En la zona hora de [^,]+, el [^,]+ pon (?P<title>.+?) para ")),
    ("crea-shared", re.compile(r"^Crea (?P<title>.+?) compartida el \d{1,2} de [a-záéíóúñ]+ de \d{4} en ")),
    ("cita-nueva", re.compile(r"^Cita nueva: (?P<title>.+?); fecha \d{1,2} de [a-záéíóúñ]+ de \d{4};")),
)


def repair(rows, protected):
    """Complete only exact, unambiguous train-vocabulary titles in weak rows."""
    output = _development(rows, protected)
    titles = set()
    for row in output:
        if row["split"] != "train" or row.get("intent") != "CREATE_EVENT":
            continue
        for entity in row["entities"]:
            value = entity.get("value")
            if (entity.get("label") == "EVENT_TITLE" and isinstance(value, str)
                    and value.strip() == value and value.casefold() not in _GENERIC
                    and value and row["text"][entity["start"]:entity["end"]] == value):
                titles.add(value)
    rules = Counter()
    for row in output:
        if (row["split"] != "train" or row.get("source") != "curated-es-v2/agreement"
                or row.get("reviewed_by_human") is not False or row.get("intent") != "CREATE_EVENT"
                or any(e["label"] == "EVENT_TITLE" for e in row["entities"])):
            continue
        # Reject all competing vocabulary mentions, including nested titles.
        matches = {(m.start(), m.end(), title) for title in titles
                   for m in re.finditer(r"(?<!\w)" + re.escape(title) + r"(?!\w)", row["text"])}
        if len(matches) != 1:
            continue
        start, end, title = next(iter(matches))
        if any(start < e["end"] and e["start"] < end for e in row["entities"]):
            continue
        for name, pattern in _SHAPES:
            match = pattern.match(row["text"])
            if match is None or match.span("title") != (start, end):
                continue
            previous = json.dumps(row["entities"], ensure_ascii=False, sort_keys=True, separators=(",", ":"))
            row["entities"].append(dict(label="EVENT_TITLE", start=start, end=end, value=title))
            row["entities"].sort(key=lambda e: (e["start"], e["end"]))
            row["title_repair"] = dict(version=VERSION, rule=name, prior_entities_sha256=_digest(previous))
            checked(row)
            rules[name] += 1
            break
    return output, dict(version=VERSION, repaired=sum(rules.values()), repairs_by_rule=dict(sorted(rules.items())))
