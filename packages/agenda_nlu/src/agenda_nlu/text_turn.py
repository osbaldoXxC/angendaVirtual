"""One experimental local agenda turn; no action, approval or identifiers."""
import json
import re
import sys
from pathlib import Path

from .creation_candidate import creation_candidate
from .dictated_creation import CREATE_VERB
from .experimental_cli import _preview_rules, _segments, _REFERENCE, preview_text
from .quoted_reference import CANCEL, COMPLETE, cancellation_candidate, completion_title, missing_title
from .scope_policy import REFUSAL, rejects_request
from .explicit_date import EXPLICIT_DATE_PATTERN, explicit_date
from .relative_dates import FUTURE_RELATIVE_PATTERN, QUERY_RELATIVE_PATTERN


_QUOTED = re.compile(r'"[^"\n]*"|“[^”\n]*”|«[^»\n]*»')
_CREATE = re.compile(r'^\s*'+CREATE_VERB+r'\b', re.I)


_OWN_DAY = (
    r'(?:qu[eé]\s+(?:tengo(?:\s+(?:en\s+mi\s+agenda|agendado|programado))?|citas\s+tengo|hay\s+en\s+mi\s+agenda)'
    r'|tengo\s+citas|dime\s+qu[eé]\s+citas\s+tengo|cu[aá]les\s+son\s+mis\s+citas'
    r'|c[oó]mo\s+(?:est[aá]\s+mi\s+agenda|tengo\s+la\s+agenda)'
    r'|(?:mu[eé]strame|consulta|ens[eé][ñn]ame|ver|quiero\s+ver)\s+(?:mi\s+agenda|mis\s+citas))'
)
_DAY = r'(' + QUERY_RELATIVE_PATTERN + r'|' + EXPLICIT_DATE_PATTERN + r')'
_RANGE_QUERY = tuple(re.compile(r'¿?\s*'+_OWN_DAY+r'\s+'+start+_DAY+connector+_DAY+r'\s*[?.!]?',re.I)
                     for start,connector in (
                         (r'entre\s+(?:el\s+)?',r'\s+y\s+(?:el\s+)?'),
                         (r'desde\s+(?:el\s+)?',r'\s+hasta\s+(?:el\s+)?'),
                         (r'del\s+',r'\s+al\s+'),(r'de\s+',r'\s+a\s+')))
_DAY_QUERY = re.compile(
    r'¿?\s*'+_OWN_DAY+r'(?:\s+(?:de|del|el|para(?:\s+el)?))?'
    r'\s+'+_DAY+r'\s*[?.!]?', re.I,
)
_MISSING_DAY = re.compile(r'¿?\s*(?:'+_OWN_DAY+r'|consulta\s+(?:la\s+)?disponibilidad)\s*[?.!]?',re.I)


_AVAILABILITY = re.compile(
    r'¿?\s*consulta\s+(?:la\s+)?disponibilidad\s+(?:(?:de|del|para)\s+)?'
    r'('+FUTURE_RELATIVE_PATTERN+r'|'+EXPLICIT_DATE_PATTERN+r')\s*[.?!]?', re.I,
)


def _valid_day(value):
    if not value[0].isdigit():
        return True
    return explicit_date(value) is not None


def interpret(text: str, model: Path) -> dict:
    predictor = None

    def infer(directory, part):
        nonlocal predictor
        if predictor is None:
            from .weak_training import turn_predictor
            predictor = turn_predictor(model)
        return predictor(directory, part)

    return _interpret(text, model, infer)


def _interpret(text, model, infer, previewer=preview_text):
    """Return a literal candidate or safe clarification; no partial batch.

    Multiple independent steps retain absolute code-point segment offsets;
    entity offsets in each result are relative to its segment. Dependencies
    require clarification before returning candidates. The caller must enforce
    authorization; confidence and a local model do not grant permission.
    """
    if not isinstance(text,str) or not text.strip() or len(text)>512 or '\n' in text or '\r' in text:
        return {'status':'clarification_required','questions':['Escribe una instrucción de agenda clara y completa.']}
    if rejects_request(text):
        return {'status':'unsupported','questions':[REFUSAL]}
    masked = _QUOTED.sub(lambda match:'■'*len(match.group()),text)
    try:
        rules = _preview_rules(masked)
        spans = _segments(masked)
        if rules.get('status') == 'split_required' or (spans is not None and len(spans)>5):
            return {'status':'split_required','questions':['Divide el mensaje en grupos de hasta cinco instrucciones.']}
        if spans is None:
            return {'status':'clarification_required','questions':['¿Puedes separar claramente las instrucciones?']}
        if len(spans)>1:
            if any(_REFERENCE.search(text[start:end]) or re.search(r'\b(?:la anterior|el anterior|esa propuesta|ese horario|la siguiente)\b', text[start:end], re.I) for start,end in spans[1:]):
                return {'status':'clarification_required',
                        'questions':['¿A qué cita o propuesta se refiere cada instrucción?']}
            return {'status':'multiple','steps':[{'start':start,'end':end,
                    'result':_interpret(text[start:end],model,infer,previewer)} for start,end in spans]}
        if _MISSING_DAY.fullmatch(text.strip()):
            return {'status':'clarification_required','questions':['¿Qué día quieres consultar?']}
        question = missing_title(text)
        if question:
            return {'status':'clarification_required','questions':[question]}
        if COMPLETE.fullmatch(text.strip()):
            title = completion_title(text)
            if title is None:
                return {'status':'clarification_required','questions':['¿Cuál es el título exacto de la cita que quieres marcar como realizada?']}
            prediction = infer(model, text)
            if not isinstance(prediction, dict) or prediction.get('status') != 'experimental_candidate':
                return {'status':'unavailable','questions':[]}
            if prediction.get('intent') != 'COMPLETE_EVENT':
                return {'status':'clarification_required','questions':['¿Quieres marcar esa cita como realizada?']}
            return {'status':'candidate','candidate':{'intent':'COMPLETE_EVENT','title':title}}
        availability = _AVAILABILITY.fullmatch(text.strip())
        interval = next((m for pattern in _RANGE_QUERY if (m := pattern.fullmatch(text.strip()))),None)
        query = availability or interval or _DAY_QUERY.fullmatch(text.strip())
        if query:
            if interval:
                first, last = (explicit_date(v) for v in interval.groups())
                if (not _valid_day(interval[2]) or not _valid_day(interval[1]) or
                        (first and last and first>last)):
                    return {'status':'clarification_required','questions':['Indica las fechas de inicio y fin en orden.']}
            if not _valid_day(query[1]):
                return {'status':'clarification_required','questions':['Indica una fecha válida de tu agenda.']}
            prediction = infer(model, text)
            if not isinstance(prediction, dict) or prediction.get("status") != "experimental_candidate":
                return {"status": "unavailable", "questions": []}
            expected = "CHECK_AVAILABILITY" if availability else "QUERY_EVENTS"
            if prediction.get("intent") != expected:
                if interval:
                    return {"status":"clarification_required","questions":["¿Quieres consultar tus citas en ese intervalo?"]}
                prompt = ("¿Quieres consultar la disponibilidad de la agenda delegada para ese día?"
                          if availability else "¿Quieres consultar las citas de tu agenda para ese día?")
                return {"status": "clarification_required", "questions": [prompt]}
            candidate = {"intent": expected, "dateText": query[1]}
            if interval:
                candidate["throughText"] = interval[2]
            return {"status": "candidate", "candidate": candidate}
        if _CREATE.match(text):
            result = creation_candidate(text,model,infer=infer)
            if result.status == 'candidate':
                return {'status':'candidate','candidate':result.candidate}
            if result.status == 'unsupported':
                return {'status':'unsupported','questions':[REFUSAL]}
            status='unavailable' if result.status=='unavailable' else 'clarification_required'
            return {'status':status,'questions':list(result.questions) or ['¿Puedes precisar los datos de la cita?']}
        if CANCEL.fullmatch(text.strip()):
            result=cancellation_candidate(text,model,preview=previewer)
            if result is not None:
                return {'status':'candidate','candidate':result}
            return {'status':'clarification_required','questions':['¿Puedes precisar la cita que deseas cancelar?']}
        preview=previewer(text,model)
        if preview.status == 'unsupported':
            return {'status':'unsupported','questions':[REFUSAL]}
        if preview.status == 'split_required':
            return {'status':'split_required','questions':list(preview.questions)}
        if preview.status == 'unavailable':
            return {'status':'unavailable','questions':['La interpretación local no está disponible.']}
        return {'status':'clarification_required','questions':list(preview.questions) or ['¿Puedes precisar qué deseas hacer?']}
    except (ValueError, TypeError, KeyError, RuntimeError, OSError, ImportError):
        return {'status':'unavailable','questions':['La interpretación local no está disponible.']}


def main(*, experimental_subwords=False, family_model=False, int8=False, quoted=False, refusals=False):
    """Read one JSON object from stdin and write only one JSON object to stdout."""
    try:
        from .auto_pipeline import current_model
        from .owner_approval import local_directory
        payload=json.load(sys.stdin)
        if not isinstance(payload,dict) or set(payload)!={'text'} or not isinstance(payload['text'],str):
            result={'status':'clarification_required','questions':['Se requiere un texto de agenda.']}
        elif rejects_request(payload['text']):
            result={'status':'unsupported','questions':[REFUSAL]}
        elif experimental_subwords or family_model or int8 or quoted or refusals:
            from .subword_turn import interpret_subwords
            result=interpret_subwords(payload['text'], local_directory()/'weak', family_model=family_model,
                                      int8=int8,quoted=quoted,refusals=refusals)
        else:
            result=interpret(payload['text'],current_model(local_directory()/'weak'))
    except (ValueError, TypeError, KeyError, RuntimeError, OSError, ImportError):
        result={'status':'unavailable','questions':['La interpretación local no está disponible.']}
    sys.stdout.write(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n')


if __name__=='__main__': main()
