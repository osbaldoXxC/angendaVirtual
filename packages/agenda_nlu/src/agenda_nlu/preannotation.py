"""Conservative, unreviewed Spanish annotation suggestions for local review.

These rules do not authenticate review, infer authorization, normalize dates or
produce an executable request. Unsupported language stays incomplete/ambiguous.
Offsets are Python Unicode code points, relative to the unmodified text.
"""
import re

from .semantic_catalog import load_catalog


# More specific patterns precede general patterns; never use a scenario label.
_INTENTS = (
    ('APPROVE_CHANGE_REQUEST', r'\b(?:aprueba|aprobar)\s+(?:la\s+)?solicitud\b'),
    ('REJECT_CHANGE_REQUEST', r'\b(?:rechaza|rechazar)\s+(?:la\s+)?solicitud\b'),
    ('WITHDRAW_CHANGE_REQUEST', r'\b(?:retira|retirar)\s+(?:mi\s+|la\s+)?solicitud\b'),
    ('CHECK_AVAILABILITY', r'\b(?:disponibilidad|(?:estoy|está|estamos)\s+libre|tengo\s+disponibilidad)\b'),
    ('SET_REMINDER', r'\b(?:(?:configura|añade|agrega)\s+(?:un\s+)?(?:recordatorio|aviso)|recuérdame(?:lo|la)?|recuerda|recordatorio|avísame|aviso)\b'),
    ('REASSIGN_EVENT', r'\b(?:reasigna|reasignar)\b'),
    ('REMOVE_ASSIGNEE', r'\b(?:retira|quitar|quita)\s+(?:al|a la|el|la)\s+(?:responsable|asignad[oa])\b'),
    ('ASSIGN_EVENT', r'\b(?:asigna(?:r|le)?|asignar|asígnale)\b'),
    ('ADD_COMMENT', r'\b(?:(?:agrega|añade|escribe|agregar)\s+(?:un\s+)?comentario|comenta)\b'),
    ('EDIT_OWN_COMMENT', r'\b(?:edita|modifica|editar)\s+(?:mi\s+)?comentario\b'),
    ('RESTORE_EVENT', r'\b(?:restaura|restaurar|recupera)\b'),
    ('DELETE_EVENT', r'\b(?:elimina|eliminar|borra|borrar)\b'),
    ('CANCEL_EVENT', r'\b(?:cancela|cancelar|canceles)\b'),
    ('RESCHEDULE_EVENT', r'\b(?:reprograma|reprogramar|mueve|mover|pospón)\b'),
    ('UPDATE_EVENT', r'\b(?:cambia|cambiar|cámbiala|cámbialo|modifica|actualiza|edita)\b'),
    ('COMPLETE_EVENT', r'\b(?:completa|completar|finaliza|realicé|marca\s+realizada)\b'),
    ('ACKNOWLEDGE_EVENT', r'\b(?:acusa\s+recibo|enterado|acuse)\b'),
    ('SET_VISIBILITY', r'\b(?:haz|pon|cambia\s+a)\s+(?:la\s+cita\s+)?(?:privad[ao]|públic[ao])\b'),
    ('SHARE_EVENT', r'\b(?:comparte|compartir)\b'),
    ('QUERY_EVENTS', r'\b(?:consulta|consultar|busca|buscar|muéstrame|muestra|qué\s+tengo|cuáles\s+son)\b'),
    ('CONFIRM_ACTION', r'\b(?:confirma|confirmar)\b'),
    ('REJECT_ACTION', r'\b(?:rechaza|rechazar)\b'),
    ('CREATE_EVENT', r'\b(?:agenda(?:r|me|mos)?|agéndame|agendes|anota(?:r|lo)?|registra(?:r)?|crea(?:r)?|programa(?:r)?|pon(?:me)?|reserva(?:r)?|aparta(?:r)?|hazme\s+un\s+espacio)\b'),
)
_PATTERNS = tuple((label, re.compile(pattern, re.IGNORECASE)) for label, pattern in _INTENTS)
_MONTH = r'(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)'
_ENTITY_PATTERNS = (
    ('DATE', rf'\b\d{{1,2}}\s+de\s+{_MONTH}(?:\s+(?:de\s+)?\d{{4}})?\b|\b(?:pasado\s+mañana|anteayer|(?<!de la )mañana|ayer|hoy)\b|\b(?:en|dentro de|hace)\s+\d+\s+(?:días?|semanas?)\b'),
    ('TIME', r'\b(?:a\s+las?|de\s+las?)\s+(?:\d{1,2}(?::\d{2})?|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?:\s*(?:a\.?m\.?|p\.?m\.?|de\s+la\s+(?:mañana|tarde|noche)))?'),
    ('REMINDER_OFFSET', r'\b(?:\d+|una?|dos|tres|media)\s+(?:minutos?|horas?|días?)\s+antes\b'),
    ('PRIORITY', r'\b(?:prioridad\s+)(?:baja|normal|alta|urgente)\b'),
    ('MODALITY', r'\b(?:presencial|virtual|telefónica|telefónico|videollamada)\b'),
    ('VISIBILITY', r'\b(?:privada|privado|pública|público)\b'),
    ('RECURRENCE', r'\b(?:cada\s+(?:día|semana|mes|año|lunes|martes|miércoles|jueves|viernes|sábado|domingo|\d+\s+(?:días|semanas|meses))|diaria|semanal|mensual)\b'),
    ('SERIES_SCOPE', r'\b(?:solo\s+esta\s+(?:cita|ocurrencia)|toda\s+la\s+serie|esta\s+y\s+las\s+futuras)\b'),
    ('REQUEST_REFERENCE', r'\bSOL-SINT-\d+\b'),
)
_ENTITY_PATTERNS = tuple((name, re.compile(pattern, re.IGNORECASE)) for name, pattern in _ENTITY_PATTERNS)


def suggest(text: str) -> dict:
    """Return candidate labels only; absent/ambiguous content is not fabricated."""
    if not isinstance(text, str) or not text.strip():
        raise ValueError('Se requiere texto no vacío')
    catalog = load_catalog()
    flags = set()
    if re.match(r'\s*(?:redacta|escribe|genera)\s+(?:un\s+)?(?:poema|canción|cuento)\b', text, re.I):
        return {'status': 'suggested', 'intents': ['OUT_OF_SCOPE'], 'entities': [], 'flags': ['out_of_scope']}
    if re.search(r'\b(?:no|nunca|jamás)\s+(?:me\s+)?(?:agenda\w*|agendes|cancel\w*|borres|crees|crea\w*|muevas|modifi\w*|confirme?s?|asign\w*)\b', text, re.I):
        flags.add('negative')
    if re.search(r'\b(?:no sé|no estoy segur[oa]|tal vez|quizá|ambigu[oa])\b', text, re.I):
        flags.add('ambiguous')
    if re.search(r'\b(?:mejor dicho|quise decir|corrijo|no,?\s+(?:mejor|a las))\b', text, re.I):
        flags.add('correction')
    hits = []
    for label, pattern in _PATTERNS:
        for m in pattern.finditer(text):
            if not any(m.start() < old[1] and old[0] < m.end() for old in hits):
                hits.append((m.start(), m.end(), label))
    hits.sort()
    # Unclassified imperative additions/removals still count against the limit.
    extra = sum(1 for match in re.finditer(r'\b(?:agrega|añade|quita|retira)\s+a\s+[A-ZÁÉÍÓÚÑ]', text)
                if not any(match.start() < end and start < match.end() for start, end, _ in hits))
    # Coordinated verbs inside a sentence are candidate steps, never actual commands.
    if len(hits) + extra > 5 or re.search(r'\b(?:seis|siete|ocho|nueve|diez|[6-9]|\d{2,})\s+(?:cosas|instrucciones|acciones|citas)\b', text, re.I):
        return {'status': 'split_required', 'intents': [], 'entities': [], 'flags': ['ambiguous', 'multiple']}
    if extra:
        flags.update(('ambiguous', 'incomplete'))
    if len(hits) + extra > 1:
        flags.add('multiple')
    if not hits:
        flags.update(('ambiguous', 'incomplete'))
    intents = [item[2] for item in hits]
    entities = []
    for label, pattern in _ENTITY_PATTERNS:
        if label not in catalog['entities']:
            continue
        for m in pattern.finditer(text):
            if any(m.start() < item['end'] and item['start'] < m.end() for item in entities):
                continue
            # Only explicit separators make multiple verb-based segments usable.
            owners = [index for index, (start, _, _) in enumerate(hits) if start <= m.start()]
            action = owners[-1] if len(hits) == 1 and owners else None
            if len(hits) > 1 and owners:
                index = owners[-1]
                prior_boundary = index == 0 or re.search(r'(?:[;.]|\by\b|\bdespués\b|\bluego\b)\s*$', text[hits[index - 1][1]:hits[index][0]], re.I)
                next_boundary = index == len(hits) - 1 or re.search(r'(?:[;.]|\by\b|\bdespués\b|\bluego\b)\s*$', text[m.end():hits[index + 1][0]], re.I)
                if prior_boundary and next_boundary:
                    action = index
            entities.append({'start': m.start(), 'end': m.end(), 'label': label, 'value': m.group(), 'action': action})
    entities.sort(key=lambda item: item['start'])
    if hits:
        available = {item['label'] for item in entities}
        if any(any(field not in available for field in catalog['intents'][intent]['required']) for intent in intents):
            flags.add('incomplete')
    # Action boundaries cannot be recovered safely from verb positions alone.
    if len(hits) > 1:
        flags.add('ambiguous')
    order = ('negative', 'ambiguous', 'incomplete', 'multiple', 'correction', 'out_of_scope')
    return {'status': 'suggested', 'intents': intents, 'entities': entities,
            'flags': [flag for flag in order if flag in flags]}
