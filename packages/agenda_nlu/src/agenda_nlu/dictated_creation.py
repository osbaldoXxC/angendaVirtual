"""Bounded Spanish transcription grammar. Preserve original code point spans."""
import re
from datetime import time

from .spanish_times import HOUR_12_PATTERN, normalize_duration, normalize_time
from .explicit_date import EXPLICIT_DATE_PATTERN, explicit_date
from .relative_dates import FUTURE_RELATIVE_PATTERN


_DAYPART_WORD = r'(?:ma[ñn]ana|tarde|noche)'
_DAYPART = r'\s+de\s+la\s+' + _DAYPART_WORD
CLOCK = (r'(?:[0-9]{2}:[0-9]{2}|' + HOUR_12_PATTERN +
         r'(?:\s+en\s+punto' + _DAYPART + r'|(?:\s+y\s+(?:cuarto|media))?(?:' + _DAYPART + r')?))')
DURATION = (r'(?:media\s+hora|(?:un\s+)?cuarto\s+de\s+hora|(?:una\s+hora|1\s+hora|'
            r'(?:[2-9]|[1-9][0-9]{1,2}|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\s+horas)'
            r'(?:\s+y\s+(?:media|cuarto|(?:[2-9]|[1-9][0-9]|quince|veinte|treinta|cuarenta|cuarenta\s+y\s+cinco)\s+minutos))?'
            r'|(?:un|1)\s+minuto|(?:[2-9]|[1-9][0-9]{1,2}|quince|veinte|treinta|cuarenta|cuarenta\s+y\s+cinco)\s+minutos)')
HOURS = (r'\s+(a\s+las?|de(?:\s+las?)?)\s+('+CLOCK+r')'
         r'(?:\s+(?:hasta\s+las?|a(?:\s+las?)?|durante)\s+('+CLOCK+'|'+DURATION+r'))?')
# Bare STT text needs explicit separators. Do not absorb a second date, slot or command.
_WORD = (r'(?!(?:hoy|ayer|anteayer|pasado|ma[ñn]ana|dentro|hace|d[ií]as?|semanas?|durante|para|en|modalidad|direcci[oó]n|motivo|lugar|'
         r'crea|agenda|ag[eé]ndame|programa|reserva|cancela|elimina|cambia|mueve|consulta|env[ií]a|compra|'
         r'titulada|asigna|reasigna|comparte|completa|marca|aprueba|rechaza|confirma|restaura|'
         r'recu[eé]rdame|av[ií]same|repite|cada|prioridad|responsables?|privad[ao]|compartid[ao]|'
         r'asistente|delegad[oa]|propietario|titular|contacto|visibilidad|recurrente|repetir|'
         r'diariamente|semanalmente|mensualmente|anualmente|recordatorio|notifica|'
         r'no|nunca|jam[aá]s|quiz[aá]s?|o|hasta|desde|la\s+una|las\s+(?:cero|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci(?:s[eé]is|siete|ocho|nueve)|veinte|veinti(?:un[ao]|[uú]n|d[oó]s|tr[eé]s|cuatro)|[0-9]+)|corrige|corrijo|correcci[oó]n|sino|mejor|'
         r'borra|reprograma|modifica|anula|luego|adem[aá]s|tal|vez|duda)(?!\w))[a-záéíóúñü0-9]+')
_FIELD = '('+_WORD+r'(?:\s+'+_WORD+r'){0,11})'
CREATE_VERB = r'(?:por\s+favor,?\s+)?(?:crea|agenda|ag[eé]ndame|programa|reserva)'
_RELATIVE = FUTURE_RELATIVE_PATTERN
_HEADER = (CREATE_VERB+r'\s+(?:una\s+cita\s+titulada\s+)?'+_FIELD+
           r'\s+(?:para\s+)?(?:el\s+(?=[0-9])|(?='+_RELATIVE+r'))('+EXPLICIT_DATE_PATTERN+'|'+_RELATIVE+r')')
_GENERIC = re.compile(r'(?:(?:una?|la|el|mi)\s+)?(?:cita|reuni[oó]n|evento|actividad|turno|espacio)',re.I)
_UNCLEAR = re.compile(r'\b(?:con|sin|entre|tambi[eé]n|despu[eé]s|calendario|recordatorio|'
                      r'lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|'
                      r'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|'
                      r'horas?|minutos?|semanas?|d[ií]as?|presencial|virtual|telef[oó]nica|'
                      r'diaria|semanal|mensualmente|privado|compartido)\b|(?:^|\s)(?:el|la|a|de|y|por)$',re.I)
_REASON = r'\s+para\s+'+_FIELD
# A dangling clock modifier cannot supply the location in either field order.
_CLOCK_AS_PLACE = (r'punto(?:\s+(?:(?:de|por)\s+la\s+' + _DAYPART_WORD +
                   r'|[ap]\.?\s*m\.?)(?!\w)|(?=\s+(?:para|modalidad|direcci[oó]n)\b|\.?$))')
_PLACE = r'\s+en\s+(?!'+_CLOCK_AS_PLACE+r')'+_FIELD
_MODE = r'\s+modalidad\s+(presencial|virtual|telef[oó]nica)'
_ADDRESS = r'\s+direcci[oó]n\s+'+_FIELD
DICTATED_DETAILS = _REASON+_PLACE+_MODE+'(?:'+_ADDRESS+r')?\.?'
DICTATED = re.compile(_HEADER+HOURS+DICTATED_DETAILS, re.I)
PLACE_FIRST = re.compile(_HEADER+HOURS+_PLACE+_REASON+_MODE+'(?:'+_ADDRESS+r')?\.?', re.I)
_ANSWER_HEADER = _HEADER+HOURS+'(?:'+_REASON+'|'+_PLACE+')'+_MODE+'(?:'+_ADDRESS+r')?\.\s+'
_REPLY = r'El\s+(?:(?:motivo|lugar)(?:\s+que\s+faltaba)?\s+es\s+)'
_REPLY_FIELD = r'(?:(?:\s+que\s+faltaba)?\s+es\s+)'+_FIELD
ANSWER = re.compile(_ANSWER_HEADER+r'(El\s+(?:motivo'+_REPLY_FIELD+'|lugar'+_REPLY_FIELD+
                    r'(?:,\s+direcci[oó]n\s+'+_FIELD+r')?)\.?)',re.I)
_DISCARD = re.compile(r'(?:no,\s*)?(?:cancela|descarta|anula|rechazo|no\s+acepto|no\s+confirmes)'
                      r'\s+(?:la|esa|esta)\s+propuesta\b[^;\r\n]*',re.I)
_NEGATED_CONFIRM = re.compile(r'(?:no(?:,\s*|\s+))?no\s+confirmo'
                              r'(?:\s+(?:la|esa|esta)\s+propuesta)?[.!]?', re.I)
_CONFIRM = re.compile(r"(?:s[ií],?\s+)?(?:confirmo|acepto)(?:\s+(?:la|esa|esta)\s+propuesta)?[.!]?", re.I)
_ANSWER_AMBIGUITY = re.compile(r'\b(?:con|sin|entre|y|tambi[eé]n|despu[eé]s|pero|salvo|excepto|'
                               r'presencial|virtual|telef[oó]nica|si|pendiente|por\s+definir)\b',re.I)


def dialogue_kind(text):
    """Recognize an explicit standalone proposal reply or data response."""
    text = text.strip()
    if _DISCARD.fullmatch(text) or _NEGATED_CONFIRM.fullmatch(text):
        return "REJECT_ACTION"
    if _CONFIRM.fullmatch(text):
        return "CONFIRM_ACTION"
    if re.fullmatch(_REPLY+r'[^;\r\n]+',text,re.I):
        return "PROVIDE_INFORMATION"
    return None


def answer_slots(match):
    """Map the literal reply only to the field omitted in the first sentence."""
    reason, place, mode, address, _, new_reason, new_place, new_address = match.groups()[5:]
    if (bool(reason)==bool(new_reason) or bool(place)==bool(new_place) or
            (address and new_address) or (mode.casefold()=="presencial")!=bool(address or new_address)):
        return None
    if any(value and _ANSWER_AMBIGUITY.search(value) for value in (new_reason,new_place,new_address)):
        return None
    return (6 if reason else 11,7 if place else 12,8,9 if address else 13)


def reply_matches(match, prediction):
    start = match.start(10)
    expected = [dict(label=label,text=match[i],start=match.start(i)-start,end=match.end(i)-start)
                for i,label in enumerate(("REASON","LOCATION","ADDRESS"),11) if match[i]]
    return (isinstance(prediction,dict) and prediction.get("status")=="experimental_candidate"
            and prediction.get("intent")=="PROVIDE_INFORMATION" and prediction.get("entity_source")=="crf"
            and prediction.get("entities")==expected)


_PARTIAL = re.compile(_HEADER+''.join('(?:'+part+')?' for part in
                                     (HOURS,_REASON,_PLACE,_MODE,_ADDRESS)),re.I)
_PARTIAL_PLACE_FIRST = re.compile(_HEADER+HOURS+_PLACE+_REASON,re.I)


def title_question(title):
    if _GENERIC.fullmatch(title) or not any(c.isalpha() for c in title):
        return "¿Cuál es el título de la cita?"
    if _UNCLEAR.search(title):
        return "¿Puedes separar el título entre comillas de los demás datos de la cita?"
    return None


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


def clock_question(value, *, final=False):
    mention=normalize_time(value)
    if mention.status=="ambiguous" and len(mention.candidates)==2:
        first,second=(item.strftime("%H:%M") for item in mention.candidates)
        field="fin" if final else "inicio"
        return f"¿Cuál es la hora de {field}, {first} o {second}?"
    return ("¿Cuál es la hora final posterior al inicio? Indícala en 24 horas." if final else
            "¿A qué hora empieza? Indica la mañana o la tarde, o usa HH:MM en 24 horas.")


def dictated_questions(text):
    """Partial matches can only produce questions. Keep the full grammar mandatory for a draft."""
    match = _PARTIAL.fullmatch(text) or _PARTIAL_PLACE_FIRST.fullmatch(text)
    if not match:
        return ()
    if match.re is _PARTIAL_PLACE_FIRST:
        title, day, connector, start, end, place, reason = match.groups()
        mode = address = None
    else:
        title, day, connector, start, end, reason, place, mode, address = match.groups()
    question = title_question(title)
    if question:
        return (question,)
    if day[0].isdigit() and explicit_date(day) is None:
        return ("¿Cuál es la fecha válida con año completo?",)
    if start and literal_clock(start) is None:
        return (clock_question(start),)
    duration=bool(end and re.fullmatch(r'\s+durante\s+',text[match.end(4):match.start(5)],re.I))
    if connector and connector.lower().startswith("de") and (not end or duration):
        return ("¿A qué hora termina la cita?",)
    if duration and normalize_duration(end).status!='resolved':
        return ("¿Cuál es la duración de la cita?",)
    if end and not duration and (literal_clock(end) is None or literal_clock(end)<=literal_clock(start)):
        return (clock_question(end,final=True),)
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
