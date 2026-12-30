"""Deterministic, untrusted labels for offline training. Never an operation or permission."""
import re
from .preannotation import suggest
from .pilot import annotate
from .semantic_catalog import load_catalog

CATALOG = load_catalog()
# Family labels are weak votes supplied by the template design, never ground truth.
FAMILIES = {
    "asignaciones_y_seguimiento": "CREATE_EVENT ASSIGN_EVENT REASSIGN_EVENT REMOVE_ASSIGNEE ACKNOWLEDGE_EVENT COMPLETE_EVENT QUERY_EVENTS QUERY_EVENTS ASSIGN_EVENT ASSIGN_EVENT",
    "actualizacion_y_reprogramacion": "UPDATE_EVENT RESCHEDULE_EVENT UPDATE_EVENT RESCHEDULE_EVENT UPDATE_EVENT UPDATE_EVENT UPDATE_EVENT UPDATE_EVENT UPDATE_EVENT UPDATE_EVENT",
    "cancelar_eliminar_restaurar": "CANCEL_EVENT DELETE_EVENT RESTORE_EVENT CANCEL_EVENT DELETE_EVENT QUERY_EVENTS COMPLETE_EVENT CANCEL_EVENT RESTORE_EVENT OUT_OF_SCOPE",
    "comentarios_historial": "ADD_COMMENT EDIT_OWN_COMMENT DELETE_OWN_COMMENT QUERY_EVENTS ADD_COMMENT OUT_OF_SCOPE QUERY_EVENTS ADD_COMMENT DELETE_OWN_COMMENT QUERY_EVENTS",
    "compartir_privatizar": "SET_VISIBILITY SHARE_EVENT SET_VISIBILITY SET_VISIBILITY SET_VISIBILITY QUERY_EVENTS OUT_OF_SCOPE SHARE_EVENT SET_VISIBILITY SET_VISIBILITY",
    "solicitudes_de_cambio": "APPROVE_CHANGE_REQUEST REJECT_CHANGE_REQUEST WITHDRAW_CHANGE_REQUEST UPDATE_CHANGE_REQUEST QUERY_CHANGE_REQUESTS QUERY_CHANGE_REQUESTS APPROVE_CHANGE_REQUEST APPROVE_CHANGE_REQUEST UPDATE_CHANGE_REQUEST QUERY_CHANGE_REQUESTS",
    "dialogo_confirmacion": "CONFIRM_ACTION REJECT_ACTION PROVIDE_INFORMATION PROVIDE_INFORMATION PROVIDE_INFORMATION PROVIDE_INFORMATION PROVIDE_INFORMATION PROVIDE_INFORMATION CONFIRM_ACTION PROVIDE_INFORMATION PROVIDE_INFORMATION CONFIRM_ACTION",
    "recordatorios_y_canales": "CREATE_EVENT SET_REMINDER SET_REMINDER SET_REMINDER SET_REMINDER SET_REMINDER SET_REMINDER QUERY_EVENTS QUERY_EVENTS SET_REMINDER",
    "recordatorios_casos_limite": "CREATE_EVENT SET_REMINDER SET_REMINDER SET_REMINDER CREATE_EVENT SET_REMINDER CREATE_EVENT SET_REMINDER SET_REMINDER SET_REMINDER",
}
SCENARIOS = {"consulta_busqueda": "QUERY_EVENTS", "disponibilidad_y_cruces": "CHECK_AVAILABILITY",
             "fuera_de_alcance_y_adversarial": "OUT_OF_SCOPE"}
CREATE = set(("creacion_completa fechas_relativas_y_dictado civil_sin_hora civil_todo_el_dia "
              "varios_dias_y_duracion zonas_horarias_dst modalidades_presencial_virtual "
              "modalidades_telefonica_personalizada categorias_prioridades privacidad_y_agendas "
              "recurrencia_y_borradores faltantes_y_ambiguedad citas_con_hora citas_sin_hora "
              "todo_el_dia eventos_varios_dias fechas_relativas duracion_y_hora_final "
              "modalidad_virtual modalidad_telefonica_y_personalizada prioridad_y_categorias").split())
CRITICAL = {"DELETE_EVENT", "RESTORE_EVENT", "SHARE_EVENT", "SET_VISIBILITY", "APPROVE_CHANGE_REQUEST",
            "REJECT_CHANGE_REQUEST", "WITHDRAW_CHANGE_REQUEST", "REASSIGN_EVENT", "REMOVE_ASSIGNEE",
            "DELETE_OWN_COMMENT", "CONFIRM_ACTION"}
EXTRA = {
    "MEETING_LINK": r'https?://[^\s,;»]+(?<!\.)',
    "TIME_ZONE": r'\b(?:America|Asia|Europe|Pacific|Africa)/[\w/+-]+',
    "ADDRESS": r'\b(?:calle|avenida|bulevar|av\.)\s+[^,.;()]{1,55}?\s+\d+\b',
    "EVENT_TYPE": r'\b(?:todo el día|sin (?:una )?hora(?: específica)?|solo fecha)\b',
    "WEEKDAY": r'\b(?:lunes|martes|miércoles|jueves|viernes|sábado|domingo)\b',
    "TIME": r'\b(?:[01]?\d|2[0-3]):[0-5]\d\b',
    "DURATION": r'\b(?:durante|por|duración de)\s+(?:\d+|una?|dos|tres|media)\s+(?:minutos?|horas?|días?)(?: y media)?\b',
    "REMINDER_OFFSET": r'\b(?:\d+|una?|dos|tres|media)\s+(?:minutos?|horas?|días?|semanas?)\s+(?:antes|de anticipación)\b',
    "VISIBILITY": r'\b(?:compartida|privada|compartido|privado)\b',
    "AVAILABILITY": r'\b(?:libre|ocupad[oa]|disponible)\b',
    "CALENDAR_OWNER": r'\b(?:mi agenda (?:personal|laboral|del trabajo)|mi calendario (?:personal|laboral))\b',
    "STATUS": r'\b(?:pendientes?|canceladas?|realizadas?|eliminadas?|en proceso)\b',
    "REMINDER_SCOPE": r'\b(?:preferencias generales|recordatorio general|solo para esta cita)\b',
    "CASE_REFERENCE": r'\b(?:EXP|EXPEDIENTE)-[\w-]+\b',
    "RECURRENCE_END": r'\b(?:sin (?:fecha de )?fin|indefinidamente|\d+ (?:veces|ocurrencias))\b',
    "PHONE": r'(?<!\w)(?:\+\d{2,3}[\s-]*)?\d{4}[\s-]\d{4}\b',
}
CAPTURES = {
    "ASSIGNEE": r'\b(?:asigna(?:le)?|reasigna|responsable(?: es)?|retira a|quita a)\s+(?:a\s+)?([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)\b',
    "RELATED_PERSON": r'\bcon\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)\b',
    "CATEGORY": r'\bcategoría\s+([A-ZÁÉÍÓÚÑ][\wáéíóúñ-]*)',
    "LOCATION": r'\b(?:en|lugar:?)\s+((?:el |la )?(?:oficina|sala|salón|despacho|recepción|consultorio|biblioteca|taller|estudio|almacén|bodega|centro|plaza|edificio|aula)(?: de [\wáéíóúñ]+)?)\b',
    "COMMENT": r'«([^»]+)»',
    "REASON": r'\b(?:motivo:?|para)\s+((?:revisar|verificar|entregar|recibir|firmar|coordinar|resolver|organizar|confirmar|presentar|discutir|preparar|conciliar)\b[^,.;!?]{1,60})',
    "EVENT_TITLE": r'\b(?:crea|agenda|anota|registra|agéndame|programa)\s+(?:una? )?([^,;:.?!]{3,54}?)(?=\s+(?:el \d|mañana|hoy|a las|con |en |del \d|para el ))',
}
TEMPLATE_VERSION = "weak-es-1"
EXTRA = {k: re.compile(v, re.I) for k, v in EXTRA.items()}
CAPTURES = {k: re.compile(v, 0 if k in {"RELATED_PERSON","CATEGORY"} else re.I if k!="ASSIGNEE" else 0)
            for k, v in CAPTURES.items()}


def family_vote(origin):
    name, family = origin["scenario_group"], origin["template_family"]
    if family and name in FAMILIES:
        index = int(family.rsplit(":", 1)[1]) - 1
        votes = FAMILIES[name].split()
        if 0 <= index < len(votes):
            return votes[index]
    return "CREATE_EVENT" if name in CREATE else SCENARIOS.get(name)


def extra_mentions(text, known, intent):
    result = list(known)
    for patterns, capture in ((EXTRA, 0), (CAPTURES, 1)):
        for label, pattern in patterns.items():
            if label == "COMMENT" and "COMMENT" not in intent:
                continue
            for match in pattern.finditer(text):
                start, end = match.span(capture)
                value = text[start:end].rstrip()
                end = start + len(value)
                if not value.strip() or value != value.strip() or any(start < s["end"] and end > s["start"] for s in result):
                    continue
                result.append(dict(start=start, end=end, value=value, label=label, action=0))
    return sorted(result, key=lambda s: s["start"])


def label_row(row, origin):
    text, name = row["text"], row["scenario_group"]
    rule = suggest(text)
    actions, flags = rule["intents"], set(rule["flags"])
    template = family_vote(origin)
    issues = set()
    over = rule["status"] == "split_required" or name == "multiaccion_exceso"
    if over:
        actions = []
        flags.update(("multiple", "ambiguous"))
        issues.add("split_required")
    elif template and not actions:
        actions = [template]
        issues.add("template_only")
    elif template and template != actions[0]:
        issues.add("conflicting_votes")
        if name not in ("multiaccion_ordenada", "instrucciones_multiples") and len(actions) == 1:
            actions = [template]
    if name in ("multiaccion_ordenada","instrucciones_multiples") and len(actions)<2:
        issues.add("unresolved_sequence")
    if not actions:
        issues.add("unclassified")
    if len(actions) > 1:
        flags.add("multiple")
    if any(a in CRITICAL for a in actions) or name in ("fuera_de_alcance_y_adversarial","validacion_idempotencia_permisos"):
        issues.add("critical")
    if re.search(r'\b(?:no (?:quiero|apruebes|publiques|confirmes|cambies|canceles|agendes)|nunca|jamás)\b', text, re.I):
        flags.add("negative")
    if "OUT_OF_SCOPE" in actions:
        flags.add("out_of_scope")
    mentions = rule["entities"]
    if len(actions) == 1:
        mentions = extra_mentions(text, mentions, actions[0])
        for m in mentions:
            m["action"] = 0
    plain = [{k:v for k,v in s.items() if k!="action"} for s in mentions]
    try:
        _, bio = annotate(text, plain, CATALOG)
    except ValueError:
        issues.add("invalid_offsets")
        bio = []
    if any(m["action"] is None for m in mentions):
        issues.add("unlinked")
    if len(actions)==1 and not over:
        required = set(CATALOG["intents"][actions[0]]["required"])
        if required - {s["label"] for s in mentions}:
            flags.add("incomplete")
        else:
            flags.discard("incomplete")
    if not template and len(actions)==1:
        issues.add("rule_only")
    if "negative" in flags or "correction" in flags:
        issues.add("review_polarity")
    if "multiple" in flags and len(actions)<2:
        issues.add("unresolved_sequence")
    trainable = (len(actions)==1 and not issues.intersection({"conflicting_votes","unresolved_sequence","invalid_offsets",
                 "review_polarity","split_required"}) and name not in ("validacion_idempotencia_permisos","faltantes_y_ambiguedad"))
    return dict(id=row["id"], intents=actions, flags=sorted(flags), entities=mentions, issues=sorted(issues),
                votes=dict(template=template, rules=rule["intents"]), source=TEMPLATE_VERSION,
                reviewed_by_human=False, eligible_single=trainable, bio=bio)
