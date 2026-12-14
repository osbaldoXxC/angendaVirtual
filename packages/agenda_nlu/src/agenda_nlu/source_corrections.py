"""Conservative, traceable corrections of selected original train templates."""
from datetime import date
from hashlib import sha256
import re

from .curation import checked
from .spanish_times import normalize_duration

_MONTHS = {name: i for i, name in enumerate(('enero','febrero','marzo','abril','mayo','junio',
                                             'julio','agosto','septiembre','octubre','noviembre','diciembre'), 1)}
_DAY = r'\d{1,2} de (?:' + '|'.join(_MONTHS) + r') de \d{4}'
_TEXT = r'[\w]+(?:[ \-]+[\w]+)*'
_REQ = r'SOL-SINT-\d+'
# Each pattern is anchored and tied to the original source family and template vote.
_RULES = (
 ('asignaciones_y_seguimiento:04','REMOVE_ASSIGNEE',
  rf'Retira a (?P<ASSIGNEE>{_TEXT}?) de los responsables de (?P<EVENT_REFERENCE>{_TEXT}?) del (?P<DATE>{_DAY})\.'),
 ('cancelar_eliminar_restaurar:02','DELETE_EVENT',
  rf'Manda a eliminadas la cita (?P<EVENT_REFERENCE>{_TEXT}?) del (?P<DATE>{_DAY}), sin borrado físico\.'),
 ('comentarios_historial:05','ADD_COMMENT',
  rf'Añade una nota de seguimiento a (?P<EVENT_REFERENCE>{_TEXT}?) del (?P<DATE>{_DAY}): (?P<COMMENT>{_TEXT})\.'),
 ('solicitudes_de_cambio:02','REJECT_CHANGE_REQUEST',
  rf'Rechaza la solicitud (?P<REQUEST_REFERENCE>{_REQ}) de mover (?P<EVENT_REFERENCE>{_TEXT}?) al (?P<DATE>{_DAY})\.'),
 ('solicitudes_de_cambio:04','UPDATE_CHANGE_REQUEST',
  rf'Modifica mi solicitud (?P<REQUEST_REFERENCE>{_REQ}): (?P<CHANGE>que {_TEXT} sea el (?P<_date>{_DAY}) a las (?P<_time>\d{{1,2}}:\d{{2}}))\.'),
 ('solicitudes_de_cambio:06','QUERY_CHANGE_REQUESTS',
  rf'¿Está aprobada mi solicitud (?P<REQUEST_REFERENCE>{_REQ}) para (?P<EVENT_REFERENCE>{_TEXT})\?'),
 ('solicitudes_de_cambio:09','UPDATE_CHANGE_REQUEST',
  rf'Cambia el lugar solicitado en (?P<REQUEST_REFERENCE>{_REQ}) a (?P<CHANGE>{_TEXT}?), conserva el resto\.'),
 ('solicitudes_de_cambio:10','QUERY_CHANGE_REQUESTS',
  rf'Consulta las solicitudes rechazadas sobre (?P<EVENT_REFERENCE>{_TEXT}?) del (?P<DATE>{_DAY})\.'),
)
_RULES = {family: (intent, re.compile(pattern)) for family, intent, pattern in _RULES}
_CLOCK = r'(?:[01]\d|2[0-3]):[0-5]\d'
_CIVIL = {
    'civil_sin_hora:06': ('CREATE_EVENT', re.compile(
        rf'Cita civil (?P<EVENT_TYPE>sin horario): (?P<EVENT_TITLE>{_TEXT}), (?P<DATE>{_DAY}), '
        rf'(?P<LOCATION>{_TEXT}), para (?P<REASON>{_TEXT})\.')),
    'civil_todo_el_dia:02': ('CREATE_EVENT', re.compile(
        rf'Agrega (?P<EVENT_TITLE>{_TEXT}?) el (?P<DATE>{_DAY}) como evento de (?P<EVENT_TYPE>día completo), '
        r'pero sigo (?P<AVAILABILITY>disponible) para otras citas\.')),
    'disponibilidad_y_cruces:05': ('CHECK_AVAILABILITY', re.compile(
        rf'¿Hay espacio para (?P<DURATION>{_TEXT}?) el (?P<DATE>{_DAY}) a partir de las (?P<TIME>{_CLOCK})\?')),
    'disponibilidad_y_cruces:10': ('CHECK_AVAILABILITY', re.compile(
        rf'Dime qué huecos autorizados tengo entre (?P<TIME>{_CLOCK}) y (?P<END_TIME>{_CLOCK}) el (?P<DATE>{_DAY})\.')),
}


def add_source_corrections(rows, candidates, assignments, weak, excluded_ids, *, civil=False):
    """Use only assigned train records; original votes never imply human review."""
    if (not isinstance(rows, list) or not isinstance(candidates, dict) or
            not isinstance(assignments, dict) or not isinstance(weak, dict) or
            not isinstance(excluded_ids, (set, frozenset))):
        raise ValueError('Invalid correction inputs')
    present = {row['id'] for row in rows}
    output = []
    for key, assignment in assignments.items():
        # Never inspect candidates or weak labels for other splits.
        if assignment.get('split') != 'train' or key in present or key in excluded_ids:
            continue
        row, vote = candidates.get(key), weak.get(key)
        if not isinstance(row, dict) or not isinstance(vote, dict):
            continue
        provenance = vote.get('provenance')
        if not isinstance(provenance, dict):
            continue
        family = provenance.get('template_family')
        extended = civil and family in _CIVIL
        rule = (_CIVIL if extended else _RULES).get(family)
        text = row.get('text')
        if (not rule or not isinstance(text, str) or row.get('id') != key or vote.get('id') != key or
                vote.get('reviewed_by_human') is not False or vote.get('split') != 'train' or
                vote.get('group') != assignment.get('group') or not assignment.get('group') or
                provenance.get('id') != key or provenance.get('source') != 'synthetic_template_v2' or
                provenance.get('scenario_group') != row.get('scenario_group') or
                provenance.get('text_sha256') != sha256(text.encode('utf8')).hexdigest() or
                vote.get('votes', {}).get('template') != rule[0]):
            continue
        match = rule[1].fullmatch(text)
        if not match:
            continue
        if any(re.search(r'\b(?:no|nunca|jamás|sin)\b', value, re.I)
               for label, value in match.groupdict().items() if label not in ('COMMENT', '_date', '_time','EVENT_TYPE')):
            continue
        if extended:
            fields = match.groupdict()
            if (family.split(':')[0] != row['scenario_group'] or
                    ('DURATION' in fields and normalize_duration(fields['DURATION']).status!='resolved') or
                    ('END_TIME' in fields and fields['TIME'] >= fields['END_TIME']) or
                    any(re.search(r'\b(?:quizás?|mejor|cancela|elimina|crea|agrega|compra|envía|o)\b', v, re.I)
                        for k,v in fields.items() if k in ('EVENT_TITLE','LOCATION','REASON'))):
                continue
        date_value = match.groupdict().get('DATE') or match.groupdict().get('_date')
        if date_value:
            day, _, month, _, year = date_value.split()
            try:
                date(int(year), _MONTHS[month], int(day))
            except ValueError:
                continue
        if match.groupdict().get('_time'):
            hour, minute = map(int, match['_time'].split(':'))
            if hour > 23 or minute > 59:
                continue
        entities = [dict(start=match.start(label), end=match.end(label), label=label, value=value)
                    for label, value in match.groupdict().items() if not label.startswith('_')]
        corrected = dict(id=key, text=text, text_sha256=provenance['text_sha256'],
                         intent=rule[0], entities=entities, group=assignment['group'], split='train',
                         source=provenance['source'], annotation_method='civil-es-v1' if extended else 'source-grammar-es-v1',
                         provenance=dict(provenance), reviewed_by_human=False)
        try:
            output.append(checked(corrected))
        except ValueError:
            continue
    return output
