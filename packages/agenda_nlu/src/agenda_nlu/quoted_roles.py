"""Conservative repair of two quoted roles in synthetic training records."""
from copy import deepcopy
from datetime import date
from hashlib import sha256
import re

from .curation import checked, encode

_MONTHS = {name: i for i, name in enumerate(('enero','febrero','marzo','abril','mayo','junio',
    'julio','agosto','septiembre','octubre','noviembre','diciembre'), 1)}
_DAY = r'\d{1,2} de (?:' + '|'.join(_MONTHS) + r') de \d{4}'
_TEXT = r'[\w]+(?:[ \-]+[\w]+)*'
_RULES = {
    'civil_sin_hora:08': (re.compile(
        rf'El (?P<DATE>{_DAY}) aparta una actividad (?P<EVENT_TYPE>sin hora) llamada '
        rf'«(?P<EVENT_TITLE>{_TEXT})», sin ocupar el día completo\.'), 'EVENT_TITLE', {'DATE','EVENT_TYPE'}),
    'modalidades_telefonica_personalizada:03': (re.compile(
        rf'Agéndame (?P<EVENT_TITLE>{_TEXT}?) el (?P<DATE>{_DAY}) en modalidad '
        rf'«(?P<MODALITY>{_TEXT})» de mi catálogo, lugar (?P<LOCATION>{_TEXT}?), '
        rf'para (?P<REASON>{_TEXT})\.'), 'MODALITY', {'EVENT_TITLE','DATE'}),
}
_AMBIGUOUS = re.compile(r'\b(?:no|nunca|jamás|sin|quizás?|mejor|o|y|luego|después|cancela|elimina|crea|agrega|compra|envía)\b', re.I)


def repair(row, vote):
    """Repair only a verified train template; no authority or catalog approval is inferred."""
    provenance = vote.get('provenance') if isinstance(vote, dict) else None
    family = provenance.get('template_family') if isinstance(provenance, dict) else None
    if family not in _RULES:
        return deepcopy(row), 'unchanged'
    if not isinstance(row, dict):
        return None, 'unclear_quoted_role'
    text = row.get('text')
    if not isinstance(text, str):
        return None, 'unclear_quoted_role'
    digest = sha256(text.encode('utf-8')).hexdigest()
    if (provenance.get('source') != 'synthetic_template_v2' or
            provenance.get('split_group') != family or
            provenance.get('scenario_group') != family.split(':')[0] or
            provenance.get('id') != row.get('id') or vote.get('id') != row.get('id') or
            provenance.get('text_sha256') != digest or vote.get('text_sha256') != digest or
            row.get('text_sha256', digest) != digest or
            not row.get('group') or vote.get('group') != row.get('group') or
            row.get('split') != 'train' or vote.get('split') != 'train' or
            row.get('reviewed_by_human') is not False or vote.get('reviewed_by_human') is not False or
            row.get('intent') != 'CREATE_EVENT' or vote.get('votes', {}).get('template') != 'CREATE_EVENT'):
        return None, 'unclear_quoted_role'
    pattern, target, required = _RULES[family]
    match = pattern.fullmatch(text)
    if not match:
        return None, 'unclear_quoted_role'
    try:
        day, _, month, _, year = match['DATE'].split()
        date(int(year), _MONTHS[month], int(day))
        checked(row)
    except (ValueError, KeyError, TypeError):
        return None, 'unclear_quoted_role'
    if any(_AMBIGUOUS.search(value) for label, value in match.groupdict().items()
           if label not in ('DATE','EVENT_TYPE')):
        return None, 'unclear_quoted_role'
    entities = row['entities']
    seen = set()
    for entity in entities:
        label = entity['label']
        if (label not in match.groupdict() or label in seen or
                (entity['start'], entity['end']) != match.span(label)):
            return None, 'unclear_quoted_role'
        seen.add(label)
    if not required.issubset(seen):
        return None, 'unclear_quoted_role'
    if target in seen and seen==set(match.groupdict()):
        return deepcopy(row), 'unchanged'
    result = deepcopy(row)
    for role in match.groupdict():
        if role in seen:
            continue
        start, end = match.span(role)
        result['entities'].append(dict(start=start, end=end, label=role, value=text[start:end]))
    result['entities'].sort(key=lambda entity: entity['start'])
    result.update(text_sha256=digest, annotation_method='quoted-roles-es-v1',provenance=deepcopy(provenance),
                  prior_annotation_sha256=sha256(encode([row])).hexdigest())
    try:
        return checked(result), 'repaired'
    except (ValueError, KeyError, TypeError):
        return None, 'unclear_quoted_role'
