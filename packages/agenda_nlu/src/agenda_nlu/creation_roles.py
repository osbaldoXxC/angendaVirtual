"""Conservative literal role repairs for a few whole-utterance train grammars."""
from copy import deepcopy
import re

from .curation import checked

# The separators are part of each anchored syntax, not learned labels. Values
# are literal mentions in the original text, never actor or authorization data.
_DATE = r'\d{1,2} de (?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre) de \d{4}'
_FIELD = r'[^,;:.!?¿¡\r\n]+'
_PATTERNS = tuple(re.compile(pattern, re.I) for pattern in (
    # Complete timed appointment, with an address and explicit reason.
    rf'Agenda en mi calendario (?:personal|laboral) una (?P<EVENT_TITLE>{_FIELD}?) el {_DATE} '
    rf'a las {_FIELD} en (?P<LOCATION>{_FIELD}?), {_FIELD}, para (?P<REASON>{_FIELD})\.',
    # Semicolon-delimited fields: their order is part of this single instruction.
    rf'Cita nueva: (?P<EVENT_TITLE>{_FIELD}); fecha {_DATE}; inicio \d{{1,2}}:\d{{2}}; '
    rf'motivo (?P<REASON>{_FIELD}); lugar (?P<LOCATION>{_FIELD}); dirección {_FIELD}; agenda (?:laboral|personal)\.',
    # A relative day with an explicit person, place and purpose.
    rf'(?:Hoy|Mañana|Pasado mañana) a las \d{{1,2}}:\d{{2}} pon (?P<EVENT_TITLE>{_FIELD}?) '
    rf'con {_FIELD} en (?P<LOCATION>{_FIELD}?), es para (?P<REASON>{_FIELD})\.',
    # Full appointment in a named calendar and with purpose following its address.
    rf'Oye, reserva en mi calendario (?:personal|laboral) el {_DATE} a las \d{{1,2}}:\d{{2}} '
    rf'para (?P<EVENT_TITLE>{_FIELD}?) en (?P<LOCATION>{_FIELD}?), {_FIELD}, '
    rf'por el tema de (?P<REASON>{_FIELD})\.',
))
_UNCERTAIN = re.compile(r'\b(?:no|sin|nunca|jamás|quizá|quizás|duda|aclara|mejor|tal\s+vez)\b', re.I)
_ADDITIONAL = re.compile(r'\b(?:y|luego|después|también)\s+(?:crea|agenda|programa|cancela|elimina|'
                         r'borra|modifica|cambia|comparte|consulta|envía|compra)\b', re.I)


def complete_roles(row):
    """Copy a train row and add only unambiguous literal roles if missing.

    Existing mismatching roles or overlapping annotations block the entire
    correction; the only extension allowed is a LOCATION cut short on its right.
    """
    if not isinstance(row, dict):
        raise ValueError('Expected a development record')
    original = deepcopy(row)
    if (row.get('split') != 'train' or row.get('intent') != 'CREATE_EVENT' or
            row.get('reviewed_by_human') is not False or not isinstance(row.get('source'), str) or
            row['source'].startswith('synthetic-') or not isinstance(row.get('text'), str) or
            not isinstance(row.get('entities'), list)):
        return original
    text = row['text']
    if _UNCERTAIN.search(text) or _ADDITIONAL.search(text):
        return original
    try:
        checked(original)
    except (ValueError, TypeError, KeyError):
        return original
    matches = [match for pattern in _PATTERNS if (match := pattern.fullmatch(text))]
    if len(matches) != 1:
        return original
    match = matches[0]
    result = deepcopy(row)
    entities = result['entities']
    for label, value in match.groupdict().items():
        if not value or value != value.strip():
            return original
        start, end = match.span(label)
        existing = [entity for entity in entities if isinstance(entity, dict) and entity.get('label') == label]
        if len(existing) > 1:
            return original
        if existing:
            prior = existing[0]
            if (prior.get('start'),prior.get('end'),prior.get('value')) == (start,end,value):
                continue
            if (label != 'LOCATION' or prior.get('start') != start or
                    type(prior.get('end')) is not int or not start < prior['end'] < end or
                    prior.get('value') != text[start:prior['end']]):
                return original
            prior.update(end=end,value=value)
        else:
            entities.append(dict(label=label,start=start,end=end,value=value))
    entities.sort(key=lambda entity: (entity['start'],entity['end']))
    try:
        checked(result)
    except (ValueError, TypeError, KeyError):
        return original
    return result
