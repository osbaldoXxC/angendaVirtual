"""Conservative train-only weak-label repair and synthetic frame augmentation.

Generated annotations are weak supervision, never human review. Validation rows
are copied unchanged and are used solely as collision guards.
"""
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
import re
from string import Formatter
from unicodedata import normalize

from .curation import checked

VERSION = "frame-data-es-v1"

# Each pattern is an independent family; all its variants share one group.
_FAMILIES = (
    ("CANCEL_EVENT", "cancela {EVENT_REFERENCE}", {"EVENT_REFERENCE": ("la visita de nutrición", "la entrevista de becas", "la revisión dental", "la junta de almacén")}),
    ("RESCHEDULE_EVENT", "reprograma {EVENT_REFERENCE} para el {DATE} a las {TIME}", {"EVENT_REFERENCE": ("la visita de nutrición", "la entrevista de becas", "la revisión dental", "la junta de almacén"), "DATE": ("lunes", "martes", "miércoles", "jueves"), "TIME": ("09:15", "10:30", "16:45", "18:20")}),
    ("UPDATE_CHANGE_REQUEST", "modifica {REQUEST_REFERENCE}: {CHANGE}", {"REQUEST_REFERENCE": ("mi solicitud de la visita dental", "mi petición de la reunión vecinal", "mi solicitud de la entrevista", "mi petición de la consulta médica"), "CHANGE": ("cambiar el lugar al auditorio", "mover la hora a las diez", "cambiar el título a informe final", "mover la fecha al viernes")}),
    ("QUERY_EVENTS", "busca las citas de {CALENDAR_OWNER} sobre {CASE_REFERENCE}", {"CALENDAR_OWNER": ("mi coordinadora", "mi responsable", "mi supervisora", "mi compañero"), "CASE_REFERENCE": ("el expediente FICTICIO-701", "el expediente FICTICIO-702", "el expediente FICTICIO-703", "el expediente FICTICIO-704")}),
    ("CREATE_EVENT", "crea una cita titulada {EVENT_TITLE} para el {DATE} a las {TIME}", {"EVENT_TITLE": ("revisión del archivo", "entrega de materiales", "seguimiento de talleres", "reunión de presupuesto"), "DATE": ("lunes", "martes", "miércoles", "jueves"), "TIME": ("08:15", "11:30", "15:45", "17:20")}),
    ("CREATE_EVENT", "agenda {EVENT_TITLE} de {TIME} a {END_TIME}", {"EVENT_TITLE": ("revisión del archivo", "entrega de materiales", "seguimiento de talleres", "reunión de presupuesto"), "TIME": ("08:15", "10:30", "14:45", "16:20"), "END_TIME": ("09:15", "11:30", "15:45", "17:20")}),
    ("CREATE_EVENT", "registra {EVENT_TITLE} para el {DATE} en {LOCATION}", {"EVENT_TITLE": ("ensayo de cerámica", "revisión de planos", "taller de dibujo", "charla de jardinería"), "DATE": ("lunes próximo", "martes próximo", "miércoles próximo", "jueves próximo"), "LOCATION": ("la sala azul", "el taller norte", "el aula verde", "la biblioteca")}),
    ("CREATE_EVENT", "apunta {EVENT_TITLE} el {DATE} a las {TIME}", {"EVENT_TITLE": ("sesión de cartografía", "inventario de herramientas", "muestra de textiles", "reunión de tutores"), "DATE": ("lunes entrante", "martes entrante", "miércoles entrante", "jueves entrante"), "TIME": ("nueve", "diez y media", "once", "cinco de la tarde")}),
    ("UPDATE_EVENT", "para {EVENT_REFERENCE} cambia el lugar a {LOCATION}", {"EVENT_REFERENCE": ("mi cita de optometría", "la reunión del comité", "mi entrevista de trabajo", "la revisión del equipo"), "LOCATION": ("la sala verde", "el auditorio", "la biblioteca", "el salón norte")}),
    ("QUERY_EVENTS", "localiza {EVENT_REFERENCE} para el {DATE}", {"EVENT_REFERENCE": ("mi cita de optometría", "la reunión del comité", "mi entrevista de trabajo", "la revisión del equipo"), "DATE": ("lunes próximo", "martes próximo", "miércoles próximo", "jueves próximo")}),
    ("EDIT_OWN_COMMENT", "edita {COMMENT_REFERENCE}: {COMMENT}", {"COMMENT_REFERENCE": ("mi comentario sobre la visita", "mi comentario sobre la reunión", "mi nota de la entrevista", "mi nota de la revisión"), "COMMENT": ("llevaré los documentos", "faltan las firmas", "ya tengo el informe", "confirmaré la asistencia")}),
    ("QUERY_EVENTS", "consulta la agenda de {CALENDAR_OWNER} para el {DATE}", {"CALENDAR_OWNER": ("mi coordinadora", "mi responsable", "mi supervisora", "mi compañero"), "DATE": ("lunes", "martes", "miércoles", "jueves")}),
)
_TITLE = re.compile(r"\buna cita titulada (?P<title>[\wáéíóúñÁÉÍÓÚÑ]+(?: [\wáéíóúñÁÉÍÓÚÑ]+){0,7}?) en (?:la|el) ", re.IGNORECASE)


def _key(text):
    return normalize("NFC", " ".join(text.split())).casefold()


def _digest(value):
    return sha256(value.encode("utf-8")).hexdigest()


def _repair(row):
    if row.get("reviewed_by_human") is not False or row.get("intent") != "CREATE_EVENT":
        return row, False
    if any(e["label"] == "EVENT_TITLE" for e in row["entities"]):
        return row, False
    match = _TITLE.search(row["text"])
    if not match:
        return row, False
    start, end = match.span("title")
    if any(start < e["end"] and e["start"] < end for e in row["entities"]):
        return row, False
    previous = json.dumps(row["entities"], ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    row["entities"].append(dict(label="EVENT_TITLE", start=start, end=end, value=match["title"]))
    row["entities"].sort(key=lambda e: (e["start"], e["end"]))
    row["frame_data_repair"] = dict(version=VERSION, rule="explicit-titled-appointment-v1", prior_entities_sha256=_digest(previous))
    return checked(row), True


def _render(intent, pattern, values):
    parts = list(Formatter().parse(pattern))
    fields = [field for _, field, _, _ in parts if field]
    if set(fields) != set(values) or len(set(fields)) != len(fields):
        raise ValueError("Invalid family")
    count = {len(values[field]) for field in fields}
    if len(count) != 1:
        raise ValueError("Unequal family values")
    shape = _digest(pattern)[:20]
    group = "FRAME-" + shape
    # Normalize whole pattern segments without losing spaces adjacent to slots.
    matcher = re.compile("".join(re.escape(normalize("NFC", literal).casefold()) + (".+?" if field else "") for literal, field, _, _ in parts))
    rows = []
    for index in range(count.pop()):
        text, entities = "", []
        for literal, field, _, _ in parts:
            text += literal
            if field:
                value = values[field][index]
                entities.append(dict(label=field, start=len(text), end=len(text) + len(value), value=value))
                text += value
        rows.append(checked(dict(id=group + "-" + str(index), group=group, text=text,
            text_sha256=_digest(text), intent=intent, split="train", entities=entities,
            source=VERSION, annotation_method="typed-template-v1", reviewed_by_human=False,
            pattern_sha256=_digest(pattern))))
    return matcher, rows


def _development(rows, protected):
    if not isinstance(rows, list) or not isinstance(protected, list) or any(not isinstance(x, str) for x in protected):
        raise ValueError("Expected development rows and protected texts")
    output = [deepcopy(row) for row in rows]
    if any(row.get("split") not in ("train", "validation") for row in output):
        raise ValueError("Expected development splits only")
    return output


def _add_families(output, protected, families, *, source=None, dialogue=False):
    occupied = {_key(row["text"]) for row in output} | {_key(text) for text in protected}
    guarded = {_key(row["text"]) for row in output if row["split"] == "validation"} | {_key(text) for text in protected}
    ids, groups = {row["id"] for row in output}, {row["group"] for row in output}
    counts = Counter()
    skipped = 0
    for intent, pattern, values in families:
        matcher, family = _render(intent, pattern, values)
        forms = {_key(row["text"]) for row in family}
        if (len(forms) != len(family) or forms & occupied or family[0]["group"] in groups
                or any(row["id"] in ids for row in family)
                or any(matcher.fullmatch(text) for text in guarded)):
            skipped += 1
            continue
        for row in family:
            if source is not None:
                row["source"] = source
            if dialogue or (source == REFINEMENT_VERSION and intent == "PROVIDE_INFORMATION"):
                row.update(annotation_method="typed-dialogue-template-v1", requires_context=True)
        output.extend(family)
        occupied.update(forms)
        ids.update(row["id"] for row in family)
        groups.add(family[0]["group"])
        counts[intent] += len(family)
    return counts, skipped


def prepare(rows, protected):
    """Return copied development rows and a JSON-serializable provenance summary.

    Protected texts and validation texts guard whole template shapes; their labels
    never drive repairs or generation. Reject a family on any guard collision.
    """
    output = _development(rows, protected)
    repaired = 0
    for i, row in enumerate(output):
        if row["split"] == "train":
            output[i], changed = _repair(row)
            repaired += changed
    counts, skipped = _add_families(output, protected, _FAMILIES)
    generated = sum(counts.values())
    return output, dict(version=VERSION, repaired=repaired, generated=generated,
                        skipped_families=skipped, generated_by_intent=dict(sorted(counts.items())))


_DIALOGUE_FAMILIES = (
    ("PROVIDE_INFORMATION", "El horario pendiente corresponde a las {TIME}.", {"TIME": ("08:15", "11:40", "16:25", "19:10")}),
    ("PROVIDE_INFORMATION", "Para esa propuesta serían las {TIME}.", {"TIME": ("nueve y cuarto", "diez y media", "cuatro de la tarde", "siete de la noche")}),
    ("PROVIDE_INFORMATION", "La fecha pendiente corresponde al {DATE}.", {"DATE": ("lunes próximo", "martes entrante", "miércoles siguiente", "jueves próximo")}),
    ("PROVIDE_INFORMATION", "Para esa propuesta sería el {DATE}.", {"DATE": ("14 de abril de 2029", "21 de mayo de 2029", "6 de junio de 2029", "18 de julio de 2029")}),
    ("PROVIDE_INFORMATION", "El sitio pendiente será {LOCATION}.", {"LOCATION": ("la biblioteca norte", "el aula naranja", "la sala violeta", "el salón central")}),
    ("PROVIDE_INFORMATION", "El motivo pendiente consiste en {REASON}.", {"REASON": ("revisar los planos", "preparar el informe", "ordenar los archivos", "verificar los materiales")}),
    ("REJECT_ACTION", "Descarta la propuesta para {EVENT_REFERENCE}.", {"EVENT_REFERENCE": ("la consulta dental", "mi entrevista laboral", "la reunión del comité", "mi revisión médica")}),
    ("CONFIRM_ACTION", "Confirmo la propuesta para {EVENT_REFERENCE}.", {"EVENT_REFERENCE": ("la consulta dental", "mi entrevista laboral", "la reunión del comité", "mi revisión médica")}),
)
DIALOGUE_VERSION = "frame-dialogue-es-v1"


def extend_dialogue(rows, protected):
    """Append isolated weak dialogue and refusal families, preserving input rows."""
    from .refusal_templates import _family as refusal_family, _key as refusal_key
    from .refusal_templates import generate as generate_refusals

    output = _development(rows, protected)
    counts, skipped = _add_families(output, protected, _DIALOGUE_FAMILIES,
                                    source=DIALOGUE_VERSION, dialogue=True)
    guards = output + [dict(text=text) for text in protected]
    refusals = generate_refusals(guards)
    output.extend(refusals)
    counts["OUT_OF_SCOPE"] += len(refusals)
    refusal_patterns = (
        ("Por favor traduce {value}.", ("este texto breve", "la frase del cartel", "un párrafo francés", "el título alemán")),
        ("Por favor compón un poema {value}.", ("sobre jardines", "sobre montañas", "sobre caminos", "sobre estrellas")),
        ("Te pido que compres {value}.", ("una libreta azul", "dos macetas", "una caja de tizas", "unas cuerdas")),
        ("Por favor reproduce música {value}.", ("para estudiar", "de jazz", "instrumental suave", "para bailar")),
    )
    refusal_occupied = {refusal_key(row["text"]) for row in output} | {refusal_key(text) for text in protected}
    refusal_ids = {row["id"] for row in output}
    refusal_groups = {row["group"] for row in output}
    for pattern, values in refusal_patterns:
        detector, family = refusal_family(pattern, values)
        forms = {refusal_key(row["text"]) for row in family}
        if (len(forms) != len(family) or forms & refusal_occupied or family[0]["group"] in refusal_groups
                or any(row["id"] in refusal_ids for row in family)
                or any(detector.fullmatch(text) for text in refusal_occupied)):
            continue
        output.extend(family)
        refusal_occupied.update(forms)
        refusal_ids.update(row["id"] for row in family)
        refusal_groups.add(family[0]["group"])
        counts["OUT_OF_SCOPE"] += len(family)
    return output, dict(version=DIALOGUE_VERSION, generated=sum(counts.values()),
                        skipped_dialogue_families=skipped, generated_by_intent=dict(sorted(counts.items())))


REFINEMENT_VERSION = "frame-refinement-es-v1"
_TITLE_RULES = (
    ("named-title", re.compile(r"\b(?:llamada|llamado|que se llame|titulado) (?P<title>[A-ZÁÉÍÓÚÑ][\wáéíóúñÁÉÍÓÚÑ]*(?: [\wáéíóúñÁÉÍÓÚÑ]+){0,7}),", re.UNICODE)),
    ("agenda-title-before-date", re.compile(r"^(?:En mi agenda personal agrega|Ponme) (?P<title>la [\wáéíóúñ]+(?: [\wáéíóúñ]+){0,6}?) el (?P<date>\d{1,2} de [a-záéíóúñ]+) a las ", re.IGNORECASE)),
)
_REFINEMENT_FAMILIES = (
    ("PROVIDE_INFORMATION", "La hora de inicio sería {TIME}", {"TIME": ("06:05", "09:10", "14:45", "20:55")}),
    ("PROVIDE_INFORMATION", "Mi hora preferida es {TIME}", {"TIME": ("07:15", "10:05", "15:45", "18:25")}),
    ("PROVIDE_INFORMATION", "Como hora de inicio prefiero {TIME}", {"TIME": ("08:35", "11:55", "17:05", "21:15")}),
    ("PROVIDE_INFORMATION", "Hora pendiente: {TIME}", {"TIME": ("08:10", "10:45", "14:05", "19:35")}),
    ("PROVIDE_INFORMATION", "Es a las {TIME}", {"TIME": ("07:10", "12:45", "16:05", "20:35")}),
    ("PROVIDE_INFORMATION", "Sería a las {TIME}.", {"TIME": ("06:20", "09:45", "13:15", "20:10")}),
    ("PROVIDE_INFORMATION", "Para esa opción propongo las {TIME}.", {"TIME": ("07:35", "10:50", "15:05", "18:40")}),
    ("PROVIDE_INFORMATION", "El horario que prefiero son las {TIME}.", {"TIME": ("08:25", "12:10", "14:35", "17:55")}),
    ("PROVIDE_INFORMATION", "Quedaría para las {TIME}.", {"TIME": ("06:45", "11:05", "16:15", "19:50")}),
    ("CREATE_EVENT", "organiza {EVENT_TITLE} el {DATE} en {LOCATION}", {"EVENT_TITLE": ("taller de alfarería", "revisión de documentos", "ensayo del coro", "reunión de tutores"), "DATE": ("lunes próximo", "martes entrante", "miércoles siguiente", "jueves próximo"), "LOCATION": ("la sala roja", "la oficina central", "el aula sur", "la biblioteca")}),
    ("CREATE_EVENT", "aparta en la agenda {EVENT_TITLE} para el {DATE}", {"EVENT_TITLE": ("taller de alfarería", "revisión de documentos", "ensayo del coro", "reunión de tutores"), "DATE": ("lunes próximo", "martes entrante", "miércoles siguiente", "jueves próximo")}),
    ("QUERY_EVENTS", "encuentra {EVENT_REFERENCE} correspondiente al {DATE}", {"EVENT_REFERENCE": ("mi consulta oftalmológica", "la asamblea del barrio", "mi asesoría financiera", "la revisión del vehículo"), "DATE": ("lunes próximo", "martes entrante", "miércoles siguiente", "jueves próximo")}),
    ("UPDATE_EVENT", "en {EVENT_REFERENCE} modifica el sitio a {LOCATION}", {"EVENT_REFERENCE": ("mi consulta oftalmológica", "la asamblea del barrio", "mi asesoría financiera", "la revisión del vehículo"), "LOCATION": ("la sala roja", "la oficina central", "el aula sur", "la biblioteca")}),
    ("RESCHEDULE_EVENT", "aplaza {EVENT_REFERENCE} hasta el {DATE} a las {TIME}", {"EVENT_REFERENCE": ("mi consulta oftalmológica", "la asamblea del barrio", "mi asesoría financiera", "la revisión del vehículo"), "DATE": ("lunes próximo", "martes entrante", "miércoles siguiente", "jueves próximo"), "TIME": ("08:25", "12:10", "14:35", "17:55")}),
)


def refine_frames(rows, protected):
    """Conservatively repair original weak title omissions and add isolated families."""
    output = _development(rows, protected)
    repairs = Counter()
    for row in output:
        if (row["split"] != "train" or row.get("source") != "curated-es-v2/agreement"
                or row.get("reviewed_by_human") is not False or row.get("intent") != "CREATE_EVENT"
                or any(e["label"] == "EVENT_TITLE" for e in row["entities"])):
            continue
        for name, pattern in _TITLE_RULES:
            match = pattern.search(row["text"])
            if not match:
                continue
            start, end = match.span("title")
            if any(start < e["end"] and e["start"] < end for e in row["entities"]):
                continue
            if name == "agenda-title-before-date" and not any(
                    e["label"] == "DATE" and e["value"].casefold() == match["date"].casefold()
                    for e in row["entities"]):
                continue
            previous = json.dumps(row["entities"], ensure_ascii=False, sort_keys=True, separators=(",", ":"))
            row["entities"].append(dict(label="EVENT_TITLE", start=start, end=end, value=match["title"]))
            row["entities"].sort(key=lambda e: (e["start"], e["end"]))
            row["frame_refinement"] = dict(version=REFINEMENT_VERSION, rule=name, prior_entities_sha256=_digest(previous))
            checked(row)
            repairs[name] += 1
            break
    counts, skipped = _add_families(output, protected, _REFINEMENT_FAMILIES,
                                    source=REFINEMENT_VERSION)
    return output, dict(version=REFINEMENT_VERSION, repaired=sum(repairs.values()),
                        repairs_by_rule=dict(sorted(repairs.items())), generated=sum(counts.values()),
                        skipped_families=skipped, generated_by_intent=dict(sorted(counts.items())))
