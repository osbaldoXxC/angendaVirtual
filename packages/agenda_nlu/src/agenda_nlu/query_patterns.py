"""Shared literal read grammar for intent interpretation and scope filtering."""
import re

from .explicit_date import EXPLICIT_DATE_PATTERN
from .relative_dates import FUTURE_RELATIVE_PATTERN, QUERY_RELATIVE_PATTERN


_OWN_DAY = (
    r'(?:qu[eé]\s+(?:tengo(?:\s+(?:en\s+mi\s+agenda|agendado|programado))?|citas\s+tengo|hay\s+en\s+mi\s+agenda)'
    r'|qu[eé]\s+traigo\s+(?:agendado|programado)|tengo\s+citas|dime\s+qu[eé]\s+citas\s+tengo|cu[aá]les\s+son\s+mis\s+citas'
    r'|c[oó]mo\s+(?:est[aá]\s+mi\s+agenda|tengo\s+la\s+agenda)'
    r'|(?:mu[eé]strame|consulta|ens[eé][ñn]ame|ver|quiero\s+ver)\s+(?:mi\s+agenda|mis\s+citas))'
)
_DAY = r'(' + QUERY_RELATIVE_PATTERN + r'|' + EXPLICIT_DATE_PATTERN + r')'
RANGE_QUERY = tuple(re.compile(r'¿?\s*(?:por\s+favor\s*,?\s*)?'+_OWN_DAY+r'\s+'+start+_DAY+connector+_DAY+r'\s*[?.!]?',re.I)
                     for start,connector in (
                         (r'entre\s+(?:el\s+)?',r'\s+y\s+(?:el\s+)?'),
                         (r'desde\s+(?:el\s+)?',r'\s+hasta\s+(?:el\s+)?'),
                         (r'del\s+',r'\s+al\s+'),(r'de\s+',r'\s+a\s+')))
DAY_QUERY = re.compile(
    r'¿?\s*(?:por\s+favor\s*,?\s*)?'+_OWN_DAY+r'(?:\s+(?:de|del|el|para(?:\s+el)?))?'
    r'\s+'+_DAY+r'\s*[?.!]?', re.I,
)
_OWN_AVAILABILITY = r'(?:revisa\s+si\s+)?estoy\s+libre'
MISSING_OWN_AVAILABILITY_DAY = re.compile(r'¿?\s*'+_OWN_AVAILABILITY+r'\s*[?.!]?',re.I)
MISSING_DAY = re.compile(r'¿?\s*(?:(?:por\s+favor\s*,?\s*)?'+_OWN_DAY+r'|consulta\s+(?:la\s+)?disponibilidad)\s*[?.!]?',re.I)

# Weekday names without a civil date can only lead to a question. Keep
# this form out of the executable day and range patterns.
WEEKDAY_NAME = r'(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)'
WEEKDAY_QUERY = re.compile(
    r'¿?\s*(?:(?:por\s+favor\s*,?\s*)?'+_OWN_DAY+r'|consulta\s+(?:la\s+)?disponibilidad)'
    r'(?:\s+(?:de|del|el|para(?:\s+el)?))?\s+(?:(?:pr[oó]ximo|este|pasado)\s+)?'
    r'('+WEEKDAY_NAME+r')\s*[?.!]?',re.I)


AVAILABILITY = re.compile(
    r'¿?\s*consulta\s+(?:la\s+)?disponibilidad\s+(?:(?:de|del|el|para(?:\s+el)?)\s+)?'
    r'('+FUTURE_RELATIVE_PATTERN+r'|'+EXPLICIT_DATE_PATTERN+r')\s*[.?!]?', re.I,
)

# First-person availability recognition. Delegated reads use AVAILABILITY.
OWN_AVAILABILITY = re.compile(
    r'\s*¿?\s*revisa\s+si\s+estoy\s+libre\s+(?:(?:el|para(?:\s+el)?)\s+)?'
    r'('+FUTURE_RELATIVE_PATTERN+r'|'+EXPLICIT_DATE_PATTERN+r')\s*[.?!]?\s*', re.I,
)

_QUOTED_TITLE = r'(?:«[^«»"“”;\r\n]+»|"[^«»"“”;\r\n]+"|“[^«»"“”;\r\n]+”)'
_FILTER_SUFFIX = re.compile(
    r'\s+(?:(?:con\s+el\s+t[ií]tulo|tituladas)\s+(?P<title>'+_QUOTED_TITLE+r')'
    r'(?:\s+con\s+prioridad\s+(?P<title_priority>baja|normal|alta|urgente))?'
    r'|con\s+prioridad\s+(?P<priority>baja|normal|alta|urgente))\s*[?.!]?\s*$',re.I)
_FILTER_FIRST = re.compile(
    r'¿?\s*(?:busca\s+mis\s+citas|consulta\s+mis\s+citas|tengo\s+citas)\s+'
    r'(?:tituladas|con\s+el\s+t[ií]tulo)\s+(?P<title>'+_QUOTED_TITLE+r')'
    r'(?:\s+(?:(?:el\s+)?(?P<absolute>'+EXPLICIT_DATE_PATTERN+r')|(?P<relative>'+QUERY_RELATIVE_PATTERN+r')))?'
    r'\s*[?.!]?\s*$',re.I)
_OWN_MISSING = re.compile(r'¿?\s*(?:por\s+favor\s*,?\s*)?'+_OWN_DAY+r'\s*[?.!]?\s*$',re.I)


def filtered_query(text):
    """Recognize a literal title/priority filter, preserving input values.

    None means not a filtered grammar; missing date and invalid title are
    returned explicitly so callers can request clarification.
    """
    first = _FILTER_FIRST.fullmatch(text)
    if first:
        title = first['title'][1:-1]
        return dict(date=first['absolute'] or first['relative'], title=title,
                    invalid_title=not _valid_title(title))
    suffix = _FILTER_SUFFIX.search(text)
    if not suffix:
        return None
    base = text[:suffix.start()].strip()
    if base.endswith((".","?","!")):
        return None
    interval = next((m for pattern in RANGE_QUERY if (m := pattern.fullmatch(base))),None)
    day = DAY_QUERY.fullmatch(base)
    if not interval and not day and not _OWN_MISSING.fullmatch(base):
        return None
    title = suffix['title'][1:-1] if suffix['title'] else None
    return dict(date=interval[1] if interval else day[1] if day else None,
                through=interval[2] if interval else None,
                title=title, priority=suffix['title_priority'] or suffix['priority'],
                invalid_title=title is not None and not _valid_title(title))


def _valid_title(value):
    return (bool(value.strip()) and value==value.strip() and "\x00" not in value and
            all(not 0xD800 <= ord(char) <= 0xDFFF for char in value) and
            sum(2 if ord(char)>0xFFFF else 1 for char in value)<=256)
