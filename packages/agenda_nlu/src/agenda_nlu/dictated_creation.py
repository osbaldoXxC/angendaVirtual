"""Bounded Spanish transcription grammar. Preserve original code point spans."""
import re
from datetime import time

from .spanish_times import normalize_time


CLOCK = (r'(?:[0-9]{2}:[0-9]{2}|(?:una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|[1-9]|1[0-2])'
         r'(?:\s+y\s+(?:cuarto|media))?(?:\s+de\s+la\s+(?:ma[ñn]ana|tarde|noche))?)')
HOURS = (r'\s+(a\s+las?|de(?:\s+las?)?)\s+('+CLOCK+r')'
         r'(?:\s+(?:hasta\s+las?|a(?:\s+las?)?)\s+('+CLOCK+r'))?')
# Bare STT text needs explicit separators. Do not absorb a second date, slot or command.
_WORD = (r'(?!(?:hoy|ayer|pasado|ma[ñn]ana|para|en|modalidad|direcci[oó]n|motivo|lugar|'
         r'crea|agenda|programa|cancela|elimina|cambia|mueve|consulta|env[ií]a|compra|'
         r'no|nunca|jam[aá]s|quiz[aá]s?|o|hasta|desde|las)(?!\w))[a-záéíóúñü0-9]+')
_FIELD = '('+_WORD+r'(?:\s+'+_WORD+r'){0,11})'
DICTATED = re.compile(
    r'(?:crea|agenda|programa)\s+una\s+cita\s+titulada\s+'+_FIELD+
    r'\s+(hoy|ma[ñn]ana|pasado\s+ma[ñn]ana)'+HOURS+
    r'\s+para\s+'+_FIELD+r'\s+en\s+'+_FIELD+
    r'\s+modalidad\s+(presencial|virtual|telef[oó]nica)'
    r'(?:\s+direcci[oó]n\s+'+_FIELD+r')?', re.I)


def literal_clock(value):
    if re.fullmatch(r'[0-9]{2}:[0-9]{2}', value):
        try:
            return time.fromisoformat(value)
        except ValueError:
            return None
    if not re.fullmatch(CLOCK, value, re.I):
        return None
    mention = normalize_time(value)
    return mention.value if mention.status == 'resolved' else None
