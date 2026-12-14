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
         r'no|nunca|jam[aá]s|quiz[aá]s?|o|hasta|desde|las|corrige|corrijo|correcci[oó]n|sino|mejor|'
         r'borra|reprograma|modifica|anula|luego|adem[aá]s|tal|vez|duda)(?!\w))[a-záéíóúñü0-9]+')
_FIELD = '('+_WORD+r'(?:\s+'+_WORD+r'){0,11})'
_HEADER = (r'(?:crea|agenda|programa)\s+una\s+cita\s+titulada\s+'+_FIELD+
           r'\s+(hoy|ma[ñn]ana|pasado\s+ma[ñn]ana)')
_REASON = r'\s+para\s+'+_FIELD
_PLACE = r'\s+en\s+'+_FIELD
_MODE = r'\s+modalidad\s+(presencial|virtual|telef[oó]nica)'
_ADDRESS = r'\s+direcci[oó]n\s+'+_FIELD
DICTATED = re.compile(_HEADER+HOURS+_REASON+_PLACE+_MODE+'(?:'+_ADDRESS+')?', re.I)
_PARTIAL = re.compile(_HEADER+''.join('(?:'+part+')?' for part in
                                     (HOURS,_REASON,_PLACE,_MODE,_ADDRESS)),re.I)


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


def dictated_questions(text):
    """Partial matches can only produce questions. Keep the full grammar mandatory for a draft."""
    match = _PARTIAL.fullmatch(text)
    if not match:
        return ()
    _, _, connector, start, end, reason, place, mode, address = match.groups()
    if start and literal_clock(start) is None:
        return ("¿A qué hora empieza? Indica la mañana o la tarde, o usa HH:MM en 24 horas.",)
    if connector and connector.lower().startswith("de") and not end:
        return ("¿A qué hora termina la cita?",)
    if end and (literal_clock(end) is None or literal_clock(end)<=literal_clock(start)):
        return ("¿Cuál es la hora final posterior al inicio? Indícala en 24 horas.",)
    if address and mode and mode.casefold()!="presencial":
        return ("¿La cita es presencial o a distancia?",)
    missing = []
    if not start:
        missing.append("¿A qué hora comienza?")
    if not reason:
        missing.append("¿Cuál es el motivo?")
    if not place:
        missing.append("¿Cuál es el lugar?")
    if not mode:
        missing.append("¿La cita es presencial, virtual o telefónica?")
    elif mode.casefold()=="presencial" and not address:
        missing.append("¿Cuál es la dirección de la cita presencial?")
    return tuple(missing)
