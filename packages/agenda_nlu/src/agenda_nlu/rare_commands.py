"""Independent synthetic families for rare intents; train only, never human reviewed."""
import hashlib
import re
from unicodedata import normalize
from collections import Counter

from .curation import checked
from .semantic_catalog import load_catalog
from .short_commands import _normalized

_EVENTS = ('la consulta de Ángela', 'la reunión de Ñuñoa', 'la visita de José')
_REQUESTS = ('la solicitud de cambio de Ángela', 'la solicitud de cambio de José', 'la solicitud de cambio de Lucía')
_OWN_REQUESTS = tuple('mi solicitud de cambio para ' + event for event in _EVENTS)
_PERSONS = ('Ángela', 'José', 'Muñoz')
_COMMENTS = ('llegaré temprano', 'llevaré café', 'falta revisión')

# Each family uses at least three distinct literal values and explicit task context.
_TEMPLATES = (
 ('RESCHEDULE_EVENT','Reprograma {v} para mañana','EVENT_REFERENCE',_EVENTS),
 ('RESCHEDULE_EVENT','Pasa {v} para el 18 de marzo','EVENT_REFERENCE',_EVENTS),
 ('RESCHEDULE_EVENT','Cambia la fecha de {v} para el 23 de abril','EVENT_REFERENCE',_EVENTS),
 ('DELETE_EVENT','Elimina de la agenda {v}','EVENT_REFERENCE',_EVENTS),
 ('DELETE_EVENT','Borra de mi agenda {v}','EVENT_REFERENCE',_EVENTS),
 ('DELETE_EVENT','Manda a la papelera {v}','EVENT_REFERENCE',_EVENTS),
 ('COMPLETE_EVENT','Da por cumplida mi responsabilidad en {v}','EVENT_REFERENCE',_EVENTS),
 ('COMPLETE_EVENT','Registra que completé {v}','EVENT_REFERENCE',_EVENTS),
 ('COMPLETE_EVENT','Señala que ya hice {v}','EVENT_REFERENCE',_EVENTS),
 ('PROVIDE_INFORMATION','La fecha de la cita es {v}','DATE',('mañana','hoy','pasado mañana')),
 ('PROVIDE_INFORMATION','Para la cita la fecha será {v}','DATE',('el 14 de enero','el 21 de febrero','el 9 de marzo')),
 ('PROVIDE_INFORMATION','La fecha que falta para la cita es {v}','DATE',('el 3 de abril','el 8 de mayo','el 12 de junio')),
 ('REJECT_ACTION','No acepto la propuesta de {v}','EVENT_REFERENCE',_EVENTS),
 ('REJECT_ACTION','Rechazo la propuesta para {v}','EVENT_REFERENCE',_EVENTS),
 ('REJECT_ACTION','Descarta la propuesta para {v}','EVENT_REFERENCE',_EVENTS),
 ('REASSIGN_EVENT','Reasigna la cita de seguimiento a {v}','ASSIGNEE',_PERSONS),
 ('REASSIGN_EVENT','Cambia el responsable de la cita de seguimiento por {v}','ASSIGNEE',_PERSONS),
 ('REASSIGN_EVENT','Pon a {v} en lugar del responsable actual de la cita de seguimiento','ASSIGNEE',_PERSONS),
 ('REMOVE_ASSIGNEE','Retira a {v} de los responsables de la cita de seguimiento','ASSIGNEE',_PERSONS),
 ('REMOVE_ASSIGNEE','Quita a {v} de la asignación de la cita de seguimiento','ASSIGNEE',_PERSONS),
 ('REMOVE_ASSIGNEE','Desvincula a {v} como responsable de la cita de seguimiento','ASSIGNEE',_PERSONS),
 ('SET_VISIBILITY','Cambia a privada la visibilidad de {v}','EVENT_REFERENCE',_EVENTS),
 ('SET_VISIBILITY','Pon visibilidad compartida a {v}','EVENT_REFERENCE',_EVENTS),
 ('SET_VISIBILITY','Configura como privada {v}','EVENT_REFERENCE',_EVENTS),
 ('REJECT_CHANGE_REQUEST','Registra mi rechazo de {v}','REQUEST_REFERENCE',_REQUESTS),
 ('REJECT_CHANGE_REQUEST','Marca como rechazada {v}','REQUEST_REFERENCE',_REQUESTS),
 ('REJECT_CHANGE_REQUEST','Deniega {v}','REQUEST_REFERENCE',_REQUESTS),
 ('WITHDRAW_CHANGE_REQUEST','Solicito retirar {v}','REQUEST_REFERENCE',_OWN_REQUESTS),
 ('WITHDRAW_CHANGE_REQUEST','Quiero retirar {v}','REQUEST_REFERENCE',_OWN_REQUESTS),
 ('WITHDRAW_CHANGE_REQUEST','Retiro {v}','REQUEST_REFERENCE',_OWN_REQUESTS),
 ('QUERY_CHANGE_REQUESTS','Muéstrame las solicitudes de cambio de {v}','EVENT_REFERENCE',_EVENTS),
 ('QUERY_CHANGE_REQUESTS','Consulta las solicitudes de cambio para {v}','EVENT_REFERENCE',_EVENTS),
 ('QUERY_CHANGE_REQUESTS','¿Qué solicitudes de cambio hay para {v}?','EVENT_REFERENCE',_EVENTS),
 ('DELETE_OWN_COMMENT','Borra mi último comentario de {v}','EVENT_REFERENCE',_EVENTS),
 ('DELETE_OWN_COMMENT','Elimina mi último comentario en {v}','EVENT_REFERENCE',_EVENTS),
 ('DELETE_OWN_COMMENT','Quita mi último comentario en {v}','EVENT_REFERENCE',_EVENTS),
 ('ADD_COMMENT','Agrega a la cita de seguimiento el comentario: {v}','COMMENT',_COMMENTS),
 ('ADD_COMMENT','Escribe este comentario en la cita de seguimiento: {v}','COMMENT',_COMMENTS),
 ('ADD_COMMENT','Añade a la cita de seguimiento este comentario: {v}','COMMENT',_COMMENTS),
 ('EDIT_OWN_COMMENT','Cambia mi comentario de la cita de seguimiento a {v}','COMMENT',_COMMENTS),
 ('EDIT_OWN_COMMENT','Edita mi comentario de la cita de seguimiento para que diga {v}','COMMENT',_COMMENTS),
 ('EDIT_OWN_COMMENT','Sustituye el texto de mi comentario en la cita de seguimiento por {v}','COMMENT',_COMMENTS),
 ('UPDATE_CHANGE_REQUEST','Modifica mi solicitud de cambio de la visita: {v}','CHANGE',('la fecha será el martes','el lugar será Puebla','la hora será a las tres')),
 ('UPDATE_CHANGE_REQUEST','Edita mi solicitud de cambio de la visita para indicar que {v}','CHANGE',('la fecha será el lunes','el lugar será Mérida','la hora será a las cuatro')),
 ('UPDATE_CHANGE_REQUEST','Actualiza mi solicitud de cambio de la visita con esto: {v}','CHANGE',('la fecha será el viernes','el lugar será Oaxaca','la hora será a las cinco')),
)


def _words(text):
    return " ".join(re.findall(r"\w+", normalize("NFKC", text).casefold()))


def _matches_family(template, texts):
    # The inserted phrase can be any mention, including ones never generated.
    left, right = (_words(part) for part in template.split("{v}"))
    prefix = left + " " if left else ""
    suffix = " " + right if right else ""
    return any(text.startswith(prefix) and text.endswith(suffix)
               and len(text) > len(prefix) + len(suffix) for text in texts)


def add_rare_commands(rows, candidates):
    """Return additional checked training rows; other rows guard collisions only."""
    if not isinstance(rows, list) or not isinstance(candidates, dict):
        raise ValueError('Expected development list and candidate mapping')
    guards = list(rows) + list(candidates.values())
    if any(not isinstance(row, dict) or not isinstance(row.get('text'), str) for row in guards):
        raise ValueError('Every collision guard requires text')
    if any(row.get('split') not in ('train', 'validation') for row in rows):
        raise ValueError('Development rows must be train or validation only')
    texts = {_normalized(row['text']) for row in guards}
    ids = {row.get('id') for row in guards}
    groups = {row.get('group') for row in guards}
    catalog = load_catalog()
    counts = Counter(row.get('intent') for row in rows if row['split'] == 'train')
    forms = {_words(row["text"]) for row in guards}
    output = []
    for intent, template, label, values in _TEMPLATES:
        if counts[intent] >= 10:
            continue
        family = _normalized(template)
        if _matches_family(template, forms):
            continue
        group = 'synthetic-rare-' + hashlib.sha256(family.encode('utf8')).hexdigest()[:16]
        if group in groups:
            continue
        pending = []
        for index, value in enumerate(values):
            text = template.replace('{v}', value)
            identifier = group + '-' + str(index + 1)
            if _normalized(text) in texts or identifier in ids:
                pending = []
                break
            start = text.index(value)
            entities = [dict(start=start, end=start + len(value), label=label, value=value)]
            secondary = None
            if intent == 'RESCHEDULE_EVENT':
                secondary = ('DATE', text.rsplit(' para ', 1)[1])
            elif intent == 'SET_VISIBILITY':
                secondary = ('VISIBILITY', 'compartida' if 'compartida' in text else 'privada')
            elif intent in {'REASSIGN_EVENT', 'REMOVE_ASSIGNEE', 'ADD_COMMENT', 'EDIT_OWN_COMMENT'}:
                secondary = ('EVENT_REFERENCE', 'la cita de seguimiento')
            elif intent == 'DELETE_OWN_COMMENT':
                secondary = ('COMMENT_REFERENCE', 'mi último comentario')
            elif intent == 'UPDATE_CHANGE_REQUEST':
                secondary = ('REQUEST_REFERENCE', 'mi solicitud de cambio de la visita')
            if secondary:
                kind, mention = secondary
                start = text.index(mention)
                entities.append(dict(start=start, end=start + len(mention), label=kind, value=mention))
            required = set(catalog['intents'][intent]['required'])
            if required.difference(e['label'] for e in entities):
                raise ValueError('Synthetic action missing a required role')
            entities.sort(key=lambda entity: entity['start'])
            pending.append(checked(dict(id=identifier, text=text, intent=intent, entities=entities,
                                        group=group, split='train', source='synthetic-rare-v2',
                                        reviewed_by_human=False)))
        if pending:
            output.extend(pending)
            texts.update(_normalized(row['text']) for row in pending)
            ids.update(row['id'] for row in pending)
            groups.add(group)
            forms.update(_words(row["text"]) for row in pending)
    return output
