"""Shared literal read grammar for intent interpretation and scope filtering."""
import re

from .explicit_date import EXPLICIT_DATE_PATTERN
from .relative_dates import FUTURE_RELATIVE_PATTERN, QUERY_RELATIVE_PATTERN


_OWN_DAY = (
    r'(?:qu[eé]\s+(?:tengo(?:\s+(?:en\s+mi\s+agenda|agendado|programado))?|citas\s+tengo|hay\s+en\s+mi\s+agenda)'
    r'|tengo\s+citas|dime\s+qu[eé]\s+citas\s+tengo|cu[aá]les\s+son\s+mis\s+citas'
    r'|c[oó]mo\s+(?:est[aá]\s+mi\s+agenda|tengo\s+la\s+agenda)'
    r'|(?:mu[eé]strame|consulta|ens[eé][ñn]ame|ver|quiero\s+ver)\s+(?:mi\s+agenda|mis\s+citas))'
)
_DAY = r'(' + QUERY_RELATIVE_PATTERN + r'|' + EXPLICIT_DATE_PATTERN + r')'
RANGE_QUERY = tuple(re.compile(r'¿?\s*'+_OWN_DAY+r'\s+'+start+_DAY+connector+_DAY+r'\s*[?.!]?',re.I)
                     for start,connector in (
                         (r'entre\s+(?:el\s+)?',r'\s+y\s+(?:el\s+)?'),
                         (r'desde\s+(?:el\s+)?',r'\s+hasta\s+(?:el\s+)?'),
                         (r'del\s+',r'\s+al\s+'),(r'de\s+',r'\s+a\s+')))
DAY_QUERY = re.compile(
    r'¿?\s*'+_OWN_DAY+r'(?:\s+(?:de|del|el|para(?:\s+el)?))?'
    r'\s+'+_DAY+r'\s*[?.!]?', re.I,
)
MISSING_DAY = re.compile(r'¿?\s*(?:'+_OWN_DAY+r'|consulta\s+(?:la\s+)?disponibilidad)\s*[?.!]?',re.I)


AVAILABILITY = re.compile(
    r'¿?\s*consulta\s+(?:la\s+)?disponibilidad\s+(?:(?:de|del|para)\s+)?'
    r'('+FUTURE_RELATIVE_PATTERN+r'|'+EXPLICIT_DATE_PATTERN+r')\s*[.?!]?', re.I,
)
