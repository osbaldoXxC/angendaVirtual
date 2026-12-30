"""Strict single timed-creation candidates; no authorization or operation execution."""
import re
from dataclasses import dataclass
from .dictated_creation import (ANSWER, CREATE_VERB, DICTATED, DICTATED_DETAILS, HOURS, PLACE_FIRST, answer_slots, dictated_questions,
                                clock_question, literal_clock, reply_matches, title_question)
from pathlib import Path
from typing import Callable

from .experimental_cli import _preview_rules, _segments
from .pilot import annotate
from .request_preparation import prepare_request
from .scope_policy import REFUSAL, rejects_request
from .semantic_catalog import load_catalog
from .explicit_date import EXPLICIT_DATE_PATTERN, explicit_date
from .relative_dates import FUTURE_RELATIVE_PATTERN
from .spanish_times import normalize_duration


@dataclass(frozen=True)
class CreationResult:
    status: str
    candidate: dict | None = None
    questions: tuple[str, ...] = ()


def _infer(model, text):
    from .weak_training import infer_text
    return infer_text(model, text)


_QUOTED = r'(?:"([^"«»“”;\r\n]+)"|«([^"«»“”;\r\n]+)»|“([^"«»“”;\r\n]+)”)'
_TITLE = re.compile(_QUOTED,re.I)
_RELATIVE = FUTURE_RELATIVE_PATTERN
# Preserve the date mention, without an article. Relative dates stay unresolved
# until the owner-selected zone and the authenticated server clock are available.
_DAY = r'(?:el\s+(?=[0-9])|(?='+_RELATIVE+r'))('+EXPLICIT_DATE_PATTERN+'|'+_RELATIVE+r')'
_NATURAL_QUOTED = re.compile(CREATE_VERB+r'\s+(?:una\s+cita\s+titulada\s+)?'+_QUOTED+
                             r'\s+(?:para\s+)?'+_DAY+HOURS+DICTATED_DETAILS,re.I)
_FULL = re.compile(
    r'(?:crea|agenda|programa)\s+(?:una\s+cita\s+(?:titulada\s+)?)?'+_QUOTED+
    r'\s+'+_DAY+HOURS+
    r',\s*(?:motivo\s*:\s*|para\s+)([^,;\r\n]+),\s*(?:lugar\s*:\s*|en\s+)([^,;\r\n]+)'
    r'(?:,\s*modalidad\s*:\s*(presencial|virtual|telefónica))?'
    r'(?:,\s*dirección\s*:\s*([^,;\r\n]+))?',re.I)
_DATE = re.compile(r'(?<!\w)(?:'+EXPLICIT_DATE_PATTERN+'|'+_RELATIVE+r')(?!\w)',re.I)
_TIME = re.compile(r'(?<![\d:])\d{1,2}:\d{2}(?![\d:])')
_FIELD = re.compile(r'\b(motivo|lugar|modalidad|direcci[oó]n)\s*:\s*([^,;\n]+)', re.I)
_LABELS = {'motivo':'REASON','lugar':'LOCATION','modalidad':'MODALITY','dirección':'ADDRESS','direccion':'ADDRESS'}
_MODALITIES = {'presencial':'IN_PERSON', 'virtual':'VIRTUAL', 'telefónica':'PHONE', 'telefonica':'PHONE'}


def creation_candidate(text: str, model: Path, *, infer: Callable = _infer, dialogue=None) -> CreationResult:
    """Extract strict literal fields; a complete result is only a backend draft.

    Accept bounded dictation or quoted title, explicit or relative day, unambiguous
    hours and explicit `motivo:`, `lugar:`, `modalidad:`, `dirección:` fields.
    The address is required for presencial. Text after a field ends at a comma,
    semicolon or newline. No clock, zone, identity, permission or confirmation
    is inferred; temporal and authorization validation remain server duties.
    """
    if not isinstance(text,str) or not text.strip() or not callable(infer):
        return CreationResult('invalid')
    if rejects_request(text):
        return CreationResult('unsupported', questions=(REFUSAL,))
    if len(text)>512 or "\n" in text or "\r" in text:
        return CreationResult("invalid")
    masked = _TITLE.sub(lambda m:" " * len(m[0]),text)
    segments = _segments(masked)
    if segments is None or len(segments) != 1:
        return CreationResult('clarification_required', questions=('¿Puedes indicar una sola cita?',))
    # Avoid treating words in a quoted title as negation.
    unquoted = re.sub(r'"[^"\n]*"|“[^”\n]*”|«[^»\n]*»', '', text)
    if re.search(r'\b(?:no|nunca|jamás|quizá|quizás|tal vez|no sé|duda)\b', unquoted, re.I):
        return CreationResult('clarification_required', questions=('¿Puedes aclarar la solicitud y confirmar los datos que deseas indicar?',))
    answer = ANSWER.fullmatch(text) if "." in text else None
    slots = answer_slots(answer) if answer else None
    primary = text.partition(".")[0] if answer else text
    try:
        if answer and (not slots or not dialogue or not reply_matches(answer,dialogue(answer[10]))):
            return CreationResult("clarification_required",questions=("¿Puedes precisar el dato faltante sin cambiar los demás?",))
        rule = _preview_rules(primary if answer else masked)
        if rule.get('status') != 'suggested' or rule.get('intents') != ['CREATE_EVENT'] or 'ambiguous' in rule.get('flags', []):
            return CreationResult('clarification_required', questions=('¿Puedes indicar claramente que deseas crear una sola cita?',))
        prediction = infer(model,primary)
        if not isinstance(prediction,dict) or prediction.get('status') != 'experimental_candidate':
            return CreationResult('unavailable')
        if prediction.get('intent') != 'CREATE_EVENT':
            return CreationResult('clarification_required', questions=('La interpretación es ambigua. ¿Deseas crear una cita?',))
    except (OSError, ValueError, TypeError, RuntimeError, ImportError):
        return CreationResult('unavailable')
    matches = []
    def add(label, match, group=0):
        value = match.group(group)
        stripped = value.strip()
        start = match.start(group) + len(value) - len(value.lstrip())
        end = start + len(stripped)
        if stripped:
            matches.append(dict(label=label,start=start,end=end,value=stripped))
    full = _FULL.fullmatch(text) or _NATURAL_QUOTED.fullmatch(text)
    dictated = DICTATED.fullmatch(text) if not full else None
    alternate = PLACE_FIRST.fullmatch(text) if not full and not dictated else None
    dictated = dictated or alternate or answer
    if full or dictated:
        if dictated:
            question = title_question(dictated[1])
            if question:
                return CreationResult("clarification_required",questions=(question,))
            full = dictated
            title, day = 1, 2
        else:
            title, day = next(i for i in (1,2,3) if full[i]), 4
        duration=bool(full[day+3] is not None and re.fullmatch(
            r'\s+durante\s+',text[full.end(day+2):full.start(day+3)],re.I))
        if full[day+1].lower().startswith("de") and (full[day+3] is None or duration):
            return CreationResult("missing_information",questions=("¿A qué hora termina la cita?",))
        reason, place = (day+5,day+4) if alternate else (day+4,day+5)
        reason, place, mode_index, address = slots or (reason,place,day+6,day+7)
        for label, group in (("EVENT_TITLE",title),("DATE",day),("TIME",day+2),
                             ("DURATION" if duration else "END_TIME",day+3),
                             ("REASON",reason),("LOCATION",place),("MODALITY",mode_index),("ADDRESS",address)):
            if full[group] is not None:
                if full[group].strip()!=full[group] or not full[group].strip():
                    return CreationResult("clarification_required",questions=("¿Puedes precisar los datos de la cita?",))
                add(label,full,group)
    else:
        questions = dictated_questions(text)
        if questions:
            return CreationResult("clarification_required",questions=questions)
        if (not _TITLE.search(text) and re.search(r'\bcita\s+titulada\s+',text,re.I)
                and re.search(r'\b'+_RELATIVE+r'\s+(?:a\s+las?|de)\s+[^,;]+?\s+para\s+',text,re.I)):
            return CreationResult("clarification_required",questions=(
                "¿Puedes precisar un único horario y separar el motivo, el lugar y la modalidad?",))
        titles=list(_TITLE.finditer(text))
        dates=list(_DATE.finditer(masked))
        times=list(_TIME.finditer(masked))
        if len(titles)>1 or len(dates)>1 or len(times)>1:
            return CreationResult("clarification_required",questions=("¿Puedes precisar la fecha y las horas de la cita?",))
        for title in titles:
            add("EVENT_TITLE",title,next(i for i in (1,2,3) if title[i]))
        for label, sequence in (("DATE",dates),("TIME",times)):
            for match in sequence:
                add(label,match)
        for match in _FIELD.finditer(masked):
            add(_LABELS[match.group(1).casefold()],match,2)
    labels=[item['label'] for item in matches]
    if len(labels)!=len(set(labels)):
        return CreationResult('clarification_required', questions=('¿Puedes indicar un solo valor para cada dato?',))
    values={item['label']:item['value'] for item in matches}
    if 'DATE' in values:
        if not re.fullmatch(_RELATIVE, values['DATE'], re.I) and explicit_date(values['DATE']) is None:
            return CreationResult('clarification_required',questions=('¿Cuál es la fecha válida con año completo?',))
    if "TIME" in values:
        start = literal_clock(values["TIME"])
        if start is None:
            return CreationResult("clarification_required",questions=(clock_question(values["TIME"]),))
        if "END_TIME" in values:
            end = literal_clock(values["END_TIME"])
            if end is None or end <= start:
                return CreationResult("clarification_required",questions=(clock_question(values["END_TIME"],final=True),))
    if 'DURATION' in values and normalize_duration(values['DURATION']).status!='resolved':
        return CreationResult('clarification_required',questions=('¿Cuál es la duración de la cita?',))
    mode=_MODALITIES.get(values.get("MODALITY","presencial").casefold())
    if mode!="IN_PERSON" and "ADDRESS" in values:
        return CreationResult("clarification_required",questions=("¿La cita es presencial o a distancia?",))
    if mode is None:
        return CreationResult('clarification_required',questions=('¿Cuál es la modalidad: presencial, virtual o telefónica?',))
    try:
        matches.sort(key=lambda entry:entry['start'])
        annotate(text,matches,load_catalog())
    except (ValueError, TypeError, KeyError):
        return CreationResult('clarification_required',questions=('¿Puedes aclarar los límites de los datos indicados?',))
    assessment=prepare_request('CREATE_EVENT',{**values,'EVENT_TYPE':'TIMED','MODALITY':mode})
    if assessment.status != 'confirmation_required':
        return CreationResult(assessment.status,questions=assessment.questions)
    if full is None:
        return CreationResult("clarification_required",questions=("¿Puedes separar el título, la fecha, las horas, el motivo y el lugar de la cita?",))
    return CreationResult('candidate',candidate={'intent':'CREATE_EVENT','entities':matches})
