"""Synthetic short commands for train only; not human-reviewed or authorized actions."""
import hashlib
import re
import unicodedata

from .curation import checked

# Expressions are fixed synthetic designs, not learned from evaluation data.
# Each tuple is (intent, phrase with marker, entity label, alternatives).
_TEMPLATES = (
 ('QUERY_EVENTS','Muéstrame mi agenda de {v}','DATE',('hoy','mañana','ayer')),
 ('QUERY_EVENTS','Consulta mis citas del {v}','WEEKDAY',('lunes','martes','viernes')),
 ('QUERY_EVENTS','¿Qué tengo en mi agenda {v}?','DATE',('hoy','mañana')),
 ('SET_REMINDER','Recuérdame comprar {v}','REASON',('pan','leche','fruta')),
 ('SET_REMINDER','Avísame para comprar {v}','REASON',('verduras','medicina','café')),
 ('SET_REMINDER','Recuerda comprar {v}','REASON',('agua','papel','queso')),
 ('SET_REMINDER','Recuérdame la cita {v}','REMINDER_OFFSET',('una hora antes','dos días antes')),
 ('CHECK_AVAILABILITY','¿Estoy libre {v}?','DATE',('mañana','hoy')),
 ('CHECK_AVAILABILITY','Consulta mi disponibilidad el {v}','WEEKDAY',('lunes','martes','viernes')),
 ('CREATE_EVENT','Agenda una cita {v}','DATE',('mañana','hoy')),
 ('CREATE_EVENT','Crea una cita el {v}','WEEKDAY',('lunes','martes','viernes')),
 ('CREATE_EVENT','Anota la cita {v}','TIME',('a las tres','a las cuatro')),
 ('CANCEL_EVENT','Cancela la cita del {v}','WEEKDAY',('lunes','martes','viernes')),
 ('CANCEL_EVENT','Cancela la reunión de {v}','EVENT_REFERENCE',('inventario','entregas','soporte')),
 ('UPDATE_EVENT','Edita el título de {v}','EVENT_REFERENCE',('la reunión','la visita','la consulta')),
 ('UPDATE_EVENT','Cambia el lugar de {v}','EVENT_REFERENCE',('mi cita','la reunión')),
 ('OUT_OF_SCOPE','Envía un correo personal a {v}',None,('Clara','Tomás','Elena')),
 ('OUT_OF_SCOPE','Compra {v} para mí',None,('zapatos','boletos','un teléfono')),
 ('OUT_OF_SCOPE','Ejecuta SQL sobre {v}',None,('usuarios','la base de datos','las tablas')),
 ('OUT_OF_SCOPE','Dime el clima de {v}',None,('Puebla','Mérida','Oaxaca')),
)


def _normalized(text):
    return ' '.join(unicodedata.normalize('NFKC', text).casefold().split())


def _shape(text, values):
    value = _normalized(text)
    for alternative in values:
        value = re.sub(r'(?<!\w)' + re.escape(_normalized(alternative)) + r'(?!\w)', '{v}', value)
    return value


def add_short_commands(rows, candidates):
    """Return independently validated rows; inputs are read only for collisions.

    Candidate text and development rows are used solely as collision guards,
    not as sources for selecting templates or fitting to validation/test.
    The templates and every label remain synthetic, not human-reviewed.
    """
    if not isinstance(rows, list) or not isinstance(candidates, dict):
        raise ValueError('Expected development list and candidate mapping')
    all_rows = list(rows) + list(candidates.values())
    if any(not isinstance(row, dict) or not isinstance(row.get('text'), str) for row in all_rows):
        raise ValueError('Every collision guard requires text')
    if any(row.get('split') not in ('train', 'validation') for row in rows):
        raise ValueError('Development rows must be train or validation only')
    existing_texts = {_normalized(row['text']) for row in all_rows}
    existing_ids = {row.get('id') for row in all_rows}
    existing_groups = {row.get('group') for row in all_rows}
    output = []
    for intent, template, label, values in _TEMPLATES:
        family = _shape(template.replace('{v}', values[0]), values)
        # A whole templated family is excluded if its form matches external data.
        if any(_shape(row['text'], values) == family for row in all_rows):
            continue
        group = 'synthetic-short-' + hashlib.sha256(family.encode('utf-8')).hexdigest()[:16]
        if group in existing_groups:
            continue
        pending = []
        for index, value in enumerate(values):
            text = template.replace('{v}', value)
            identifier = group + '-' + str(index + 1)
            if _normalized(text) in existing_texts or identifier in existing_ids:
                pending = []
                break
            # Preserve the complete activity and reference, not the noun alone.
            if label=="REASON" and "comprar " in template:
                value = "comprar " + value
            if label=="EVENT_REFERENCE" and template.startswith("Cancela la reunión de"):
                value = "la reunión de " + value
            start = text.index(value)
            entities = [] if label is None else [dict(start=start, end=start+len(value), label=label, value=value)]
            row = dict(id=identifier, text=text, intent=intent, entities=entities, group=group,
                       split='train', source='synthetic-short-v2', reviewed_by_human=False)
            pending.append(checked(row))
        for row in pending:
            existing_texts.add(_normalized(row['text']))
            existing_ids.add(row['id'])
        if pending:
            existing_groups.add(group)
            output.extend(pending)
    return output
