"""Refine literal BIO spans in automatic training data. No changes to evaluation."""
from collections import Counter
from copy import deepcopy
import re

from .creation_roles import complete_roles
from .curation import checked, encode
from .pilot import digest

METHOD = "literal-roles-es-v1"
# "entre 15:05 y 16:05" contains two clocks, never a minute suffix "y 16".
_TIME_CONTINUATION = re.compile(r" y (?:media|cuarto|[1-5]?[0-9])(?: de la (?:mañana|tarde|noche))?\b(?!:)", re.I)
_DAY = r"\d{1,2} de [a-z]+ de [0-9]{4}"
_TEXT = r"[^,;:?!.\r\n]+?"
_ACTIONS = {
    "CANCEL_EVENT": rf"Cancela (?P<EVENT_REFERENCE>{_TEXT}) del {_DAY}, ya no se llevará a cabo\.",
    "RESTORE_EVENT": rf"Recupera (?P<EVENT_REFERENCE>{_TEXT}) del {_DAY} de mis citas eliminadas\.",
    "SHARE_EVENT": rf"Comparte (?P<EVENT_REFERENCE>{_TEXT}) del {_DAY} con mis asistentes autorizados\.",
    "ACKNOWLEDGE_EVENT": rf"Me doy por enterado de mi asignación de (?P<EVENT_REFERENCE>{_TEXT}) del {_DAY}\.",
    "CONFIRM_ACTION": rf"Sí, confirma únicamente la propuesta de (?P<EVENT_REFERENCE>{_TEXT}), no las demás\.",
    "UPDATE_EVENT": rf"Deja el resto igual, solo cambia la hora final de (?P<EVENT_REFERENCE>{_TEXT}) del {_DAY} a las (?:[01]\d|2[0-3]):[0-5]\d\.",
    "CREATE_EVENT": rf"Quiero que me apartes \d{{1,2}}:\d{{2}} del {_DAY} para (?P<EVENT_TITLE>{_TEXT}) "
                    rf"con {_TEXT}, motivo: (?P<REASON>{_TEXT}), lugar: (?P<LOCATION>{_TEXT}), dirección: {_TEXT}; "
                    rf"va en mi (?:agenda|calendario) {_TEXT}\.",
}
_DOUBTFUL = (
    ("self_correction", r"\bpasado mañana no,\s+.+?\s+mejor,"),
    ("duplicate_assignment", r"\bAsigna .+ otra vez; que no se duplique"),
    ("reminder_question", r"después de que termine,\s*¿se admite\?"),
    ("multiple_recipients", r"aviso para mí y otro para los responsables"),
    ("ambiguous_visibility", r"^Quiero que .+ se vea en la agenda compartida"),
)
_SYNTHETIC = (
    ("AVAILABILITY", "disponible"), ("ASSIGNEE", "Julia"), ("VISIBILITY", "privada"), ("WEEKDAY", "martes"),
    ("REQUEST_REFERENCE", "mi solicitud de cambio"), ("REQUEST_REFERENCE", "la solicitud de cambio"),
    ("EVENT_REFERENCE", "la cita eliminada"), ("EVENT_REFERENCE", "mi cita pendiente"),
    ("EVENT_REFERENCE", "mi cita"), ("EVENT_REFERENCE", "mi consulta"),
    ("EVENT_REFERENCE", "la cita"), ("COMMENT_REFERENCE", "mi comentario"),
)


def _add(row, role, start, end):
    previous = next((e for e in row["entities"] if e["label"] == role), None)
    if previous:
        if (previous["start"],previous["end"]) == (start,end):
            return True
        if role=="LOCATION" and previous["start"]==start and previous["end"]<end:
            row["entities"].remove(previous)
        else:
            return False
    if any(e["start"] < end and start < e["end"] for e in row["entities"]):
        return False
    row["entities"].append(dict(label=role,start=start,end=end,value=row["text"][start:end]))
    return True


def refine(row):
    """Return (copy, reason). Never treat discarded rows as human rejections."""
    if row["split"]!="train":
        raise ValueError("Refinement is restricted to training data")
    checked(row)
    text = row["text"]
    sha = digest(text.encode())
    if row.get("text_sha256", sha)!=sha:
        raise ValueError("Stale literal text")
    if row.get("reviewed_by_human") is not False or row["intent"]=="OUT_OF_SCOPE":
        return deepcopy(row), "protected"
    if row.get("annotation_method")==METHOD:
        return deepcopy(row), "unchanged"
    for reason, pattern in _DOUBTFUL:
        if re.search(pattern, text, re.I):
            return None, reason
    result = complete_roles(row)
    if row["source"]=="synthetic-coverage-v1" and not row["entities"]:
        for label, value in _SYNTHETIC:
            start = text.find(value)
            if start>=0 and not any(e["label"]==label for e in result["entities"]):
                if not _add(result,label,start,start+len(value)):
                    return None, "conflicting_roles"
    for entity in list(result["entities"]):
        value, label = entity["value"], entity["label"]
        if value!=text[entity["start"]:entity["end"]]:
            raise ValueError("Stale literal annotation")
        if label=="MEETING_LINK" and re.fullmatch(r"https://example\.com/mapa-\d+",value) and (
                text[:entity["start"]].endswith("ubicación de ejemplo ")):
            entity["label"]="MAP_LINK"
        if label=="STATUS" and value=="pendientes" and text[:entity["start"]].endswith("revisar "):
            result["entities"].remove(entity)
        if label=="TIME":
            continuation = _TIME_CONTINUATION.match(text,entity["end"])
            if continuation:
                entity.update(end=continuation.end(),value=text[entity["start"]:continuation.end()])
            if row["intent"]=="UPDATE_EVENT" and re.fullmatch(_ACTIONS["UPDATE_EVENT"],text,re.I):
                entity["label"]="END_TIME"
    grammar = _ACTIONS.get(row["intent"])
    match = re.fullmatch(grammar,text,re.I) if grammar else None
    if match:
        for label in match.groupdict():
            if not _add(result,label,*match.span(label)):
                return None, "conflicting_roles"
    if row["intent"]=="CREATE_EVENT" and not result["entities"]:
        return None, "unlabeled_creation"
    result["entities"].sort(key=lambda e:e["start"])
    if result["entities"]==row["entities"]:
        return result,"unchanged"
    counts = Counter(e["label"] for e in result["entities"])
    if any(n>1 for n in counts.values()):
        return None,"conflicting_roles"
    result.update(annotation_method=METHOD, text_sha256=sha, prior_annotation_sha256=digest(encode([row])),
                  prior_method=row.get("annotation_method",row["source"]))
    try:
        return checked(result),"refined"
    except ValueError:
        return None,"conflicting_roles"


def refine_development(rows):
    kept, excluded, reasons = [], [], Counter()
    for row in rows:
        if row["split"]=="validation":
            kept.append(deepcopy(row))
            continue
        item, reason = refine(row)
        reasons[reason]+=1
        if item is None:
            excluded.append(dict(id=row["id"],group=row["group"],reason=reason,
                                 prior_annotation_sha256=digest(encode([row]))))
        else:
            kept.append(item)
    return kept, excluded, dict(sorted(reasons.items()))
