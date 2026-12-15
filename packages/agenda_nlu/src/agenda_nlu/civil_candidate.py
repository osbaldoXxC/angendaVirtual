"""Strict literal own-calendar civil creation candidates."""
from datetime import date, timedelta
import re

from .creation_candidate import CreationResult
from .dictated_creation import CREATE_VERB, _FIELD, title_question
from .explicit_date import EXPLICIT_DATE_PATTERN, explicit_date
from .experimental_cli import _preview_rules, _segments
from .pilot import annotate
from .relative_dates import FUTURE_RELATIVE_PATTERN
from .request_preparation import prepare_request
from .scope_policy import REFUSAL, rejects_request
from .semantic_catalog import load_catalog
from .temporal_preparation import TemporalPreparation

_QUOTED = r'(?:«(?P<title_angle>[^«»"“”;\r\n]+)»|"(?P<title_straight>[^«»"“”;\r\n]+)"|“(?P<title_curly>[^«»"“”;\r\n]+)”)'
_TITLE = re.compile(r'«[^«»"“”;\r\n]+»|"[^«»"“”;\r\n]+"|“[^«»"“”;\r\n]+”')
_DAY = r'(?:el\s+(?=[0-9])|(?='+FUTURE_RELATIVE_PATTERN+r'))(?P<day>'+EXPLICIT_DATE_PATTERN+r'|'+FUTURE_RELATIVE_PATTERN+r')'
_CIVIL = (r'(?:'+_DAY+r'\s+(?P<event_type>sin\s+hora)|(?:el\s+(?P<single>'+EXPLICIT_DATE_PATTERN+
          r')|del\s+(?P<first>'+EXPLICIT_DATE_PATTERN+r')\s+al\s+(?P<last>'+EXPLICIT_DATE_PATTERN+
          r')\s+inclusive)\s+(?P<all_day>todo\s+el\s+d[ií]a)(?:\s+(?P<busy>ocupado|libre))?)')
_HEADER = (CREATE_VERB+r'\s+(?:una\s+cita\s+titulada\s+)?(?:'+_QUOTED+
           r'|(?P<title_dictated>'+_FIELD+r'))\s+'+_CIVIL)
_PARTIAL = re.compile(_HEADER+r'(?:\s+para\s+(?P<reason>'+_FIELD+r'))?'
                      r'(?:\s+en\s+(?P<place>'+_FIELD+r'))?'
                      r'(?:\s+modalidad\s+(?P<mode>virtual|telef[oó]nica|presencial))?'
                      r'(?:\s+direcci[oó]n\s+(?P<address>'+_FIELD+r'))?\.?',re.I)
_START = re.compile(r'^\s*'+CREATE_VERB+r'\b',re.I)
_MARKER = re.compile(r'\b(?:sin\s+hora|todo\s+el\s+d[ií]a)\b',re.I)
_UNSAFE = re.compile(r'\b(?:no|nunca|jamás|quizás?|tal\s+vez|duda|sin|con|entre|también|después|pero|'
                     r'salvo|excepto|pendiente|por\s+definir|ocupado|libre)\b',re.I)
_MODES = {'virtual':'VIRTUAL','telefónica':'PHONE','telefonica':'PHONE','presencial':'IN_PERSON'}


_TEMPORAL = frozenset(("DATE","END_DATE","EVENT_TYPE","AVAILABILITY","TIME","END_TIME","DURATION","TIME_ZONE","WEEKDAY"))


def consistent_dates(entities, prediction):
    """Use only the specialist's temporal spans as a veto, never as field values."""
    if (not isinstance(prediction,dict) or prediction.get("status")!="experimental_candidate" or
            prediction.get("intent")!="CREATE_EVENT" or prediction.get("entity_source")!="crf"):
        return False
    expected=[dict(label=e["label"],start=e["start"],end=e["end"],text=e["value"])
              for e in entities if e["label"] in _TEMPORAL]
    found=prediction.get("entities")
    return (isinstance(found,list) and all(isinstance(e,dict) for e in found) and
            [e for e in found if e.get("label") in _TEMPORAL]==expected)


def verify_short_civil(text,dates,short):
    """A second decoder can veto one bare title. Never supply inferred field values."""
    result=dates(text)
    match=_PARTIAL.fullmatch(text)
    if not match or not match["title_dictated"] or not match["title_dictated"].isalpha():
        return result
    answer=short(text)
    if (not isinstance(answer,dict) or answer.get("status")!="experimental_candidate" or
            answer.get("intent")!="CREATE_EVENT" or answer.get("entity_source")!="crf" or
            not isinstance(answer.get("entities"),list) or
            not all(isinstance(e,dict) for e in answer["entities"])):
        return {"status":"title_conflict"}
    start,end=match.span("title_dictated")
    expected=dict(label="EVENT_TITLE",start=start,end=end,text=text[start:end])
    if [e for e in answer["entities"] if e.get("label")=="EVENT_TITLE"]!=[expected]:
        return {"status":"title_conflict"}
    return result


def civil_candidate(text, model, *, infer, verify_dates=None):
    """Return a civil proposal or clarification. Unrelated text returns None.

    Literal spans do not provide a clock, identity, authorization or execution.
    """
    if not isinstance(text,str) or not _START.match(text):
        return None
    masked = _TITLE.sub(lambda m:' '*len(m.group()),text)
    if not _MARKER.search(masked):
        return None
    if rejects_request(text):
        return CreationResult('unsupported',questions=(REFUSAL,))
    if not callable(infer) or len(text)>512 or '\r' in text or '\n' in text:
        return CreationResult('clarification_required',questions=('¿Puedes precisar los datos de una sola cita?',))
    match = _PARTIAL.fullmatch(text)
    spans = _segments(masked)
    if not match or spans is None or len(spans)!=1:
        prompt = ('Indica la fecha completa o el rango «del … al … inclusive» antes de «todo el día».'
                  if re.search(r'\btodo\s+el\s+d[ií]a\b',masked,re.I) else '¿Puedes precisar los datos de una sola cita sin hora?')
        return CreationResult('clarification_required',questions=(prompt,))
    title_group=next(name for name in ('title_angle','title_straight','title_curly','title_dictated') if match[name] is not None)
    title=match[title_group]
    if not title.strip() or title!=title.strip():
        return CreationResult('clarification_required',questions=('¿Cuál es el título exacto de la cita?',))
    if title_group=='title_dictated':
        question=title_question(title)
        if question:
            return CreationResult('clarification_required',questions=(question,))
    day_group = 'day' if match['day'] else 'single' if match['single'] else 'first'
    day=match[day_group]
    if not re.fullmatch(FUTURE_RELATIVE_PATTERN,day,re.I) and explicit_date(day) is None:
        return CreationResult('clarification_required',questions=('¿Cuál es la fecha válida con año completo?',))
    temporal=None
    if match['all_day']:
        start_date=explicit_date(day)
        through=explicit_date(match['last'] or day)
        if not through or not start_date or through<start_date or through==date.max:
            return CreationResult('clarification_required',questions=('Indica fechas válidas en orden de inicio a fin.',))
        temporal=TemporalPreparation("ready",kind="ALL_DAY",civil_start=start_date,civil_end=through+timedelta(days=1))
    if any(_UNSAFE.search(match[name]) for name in ('reason','place','address') if match[name]):
        return CreationResult('clarification_required',questions=('¿Puedes precisar los datos de la cita?',))
    try:
        rules=_preview_rules(masked)
        if (rules.get('status')!='suggested' or rules.get('intents')!=['CREATE_EVENT'] or
                set(rules.get('flags',())) & {'ambiguous','negative','multiple','correction'}):
            return CreationResult('clarification_required',questions=('¿Deseas crear una sola cita?',))
        prediction=infer(model,text)
        if not isinstance(prediction,dict) or prediction.get('status')!='experimental_candidate':
            return CreationResult('unavailable')
        if prediction.get('intent')!='CREATE_EVENT':
            return CreationResult('clarification_required',questions=('¿Deseas crear una cita?',))
    except (OSError, ValueError, TypeError, RuntimeError, ImportError):
        return CreationResult('unavailable')
    questions=[]
    for field,question in (('reason','¿Cuál es el motivo?'),('place','¿Cuál es el lugar?'),
                           ('mode','¿Cuál es la modalidad: presencial, virtual o telefónica?')):
        if not match[field]: questions.append(question)
    mode=_MODES.get(match['mode'].casefold()) if match['mode'] else None
    if mode!='IN_PERSON' and match['address']:
        return CreationResult('clarification_required',questions=('¿La cita es presencial o a distancia?',))
    if questions:
        return CreationResult('clarification_required',questions=tuple(questions))
    entities=[]
    for label,name in (('EVENT_TITLE',title_group),('DATE',day_group),('END_DATE','last'),
                       ('EVENT_TYPE','all_day' if temporal else 'event_type'),('AVAILABILITY','busy'),
                       ('REASON','reason'),('LOCATION','place'),('MODALITY','mode'),('ADDRESS','address')):
        if match[name] is not None:
            start,end=match.span(name)
            entities.append(dict(label=label,start=start,end=end,value=text[start:end]))
    values={entity['label']:entity['value'] for entity in entities}
    try:
        annotate(text,entities,load_catalog())
        if temporal:
            # Computed boundary belongs only to the semantic check, never to the literal spans.
            values["END_DATE"]=temporal.civil_end.isoformat()
        assessment=prepare_request('CREATE_EVENT',{**values,'EVENT_TYPE':'ALL_DAY' if temporal else 'DATE_ONLY',
                                                   'MODALITY':mode},temporal=temporal)
    except (ValueError,TypeError,KeyError):
        return CreationResult('clarification_required',questions=('¿Puedes aclarar los límites de los datos?',))
    if assessment.status!='confirmation_required':
        return CreationResult(assessment.status,questions=assessment.questions)
    if verify_dates:
        verification=verify_dates(text)
        if verification=={"status":"title_conflict"}:
            return CreationResult("clarification_required",questions=(
                "¿Puedes escribir el título exacto de la cita entre comillas?",))
        if not consistent_dates(entities,verification):
            return CreationResult('clarification_required',questions=(
                '¿Puedes precisar la fecha, si la cita es sin hora o de día completo y su disponibilidad?',))
    return CreationResult('candidate',candidate={'intent':'CREATE_EVENT','entities':entities})
