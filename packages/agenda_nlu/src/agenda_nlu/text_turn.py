"""One experimental local agenda turn; no action, approval or identifiers."""
import json
import re
import sys
from functools import partial
from pathlib import Path

from .creation_priority import prioritized_creation as creation_candidate
from .dictated_creation import SPOKEN_CREATE_VERB, dialogue_kind, simple_visit_question
from .experimental_cli import _preview_rules, _segments, _REFERENCE, preview_text
from .quoted_reference import CANCEL, COMPLETE, cancellation_candidate, completion_title, missing_title
from .scope_policy import REFUSAL, rejects_request
from .explicit_date import explicit_date
from .query_patterns import (AVAILABILITY, DAY_QUERY, MISSING_DAY, MISSING_OWN_AVAILABILITY_DAY, OWN_AVAILABILITY, RANGE_QUERY, WEEKDAY_QUERY, WEEKDAY_NAME,
                             filtered_query)


_QUOTED = re.compile(r'"[^"\n]*"|“[^”\n]*”|«[^»\n]*»')
_BATCH_REFERENCE = re.compile(r'\b(?:la anterior|el anterior|esa propuesta|ese horario|la siguiente)\b', re.I)
_CREATE = re.compile(r'^\s*'+SPOKEN_CREATE_VERB+r'\b', re.I)
_CREATION_WEEKDAY = re.compile(
    r'\b(?:el\s+(?:pr[oó]ximo\s+)?|este\s+|pr[oó]ximo\s+)('+WEEKDAY_NAME+r')'
    r'(?=\s+(?:a\s+las?|de(?:\s+las?)?|sin\s+hora|todo\s+el\s+d[ií]a)\b|\s*[.!]?$)',re.I)


def weekday_question(masked):
    match=WEEKDAY_QUERY.fullmatch(masked.strip())
    if not match and _CREATE.match(masked):
        match=_CREATION_WEEKDAY.search(masked)
        if match and (len(re.findall(r'\b'+WEEKDAY_NAME+r'\b',masked,re.I))>1 or
                      re.search(r'\b(?:hoy|ayer|anteayer|ma[ñn]ana|dentro|hace)\b|\d{4}-\d\d-\d\d',
                                masked[:match.start()],re.I)):
            return "¿Puedes indicar una sola fecha con día, mes y año?"
    if not match:
        return None
    day=match[1].casefold().replace("miercoles","miércoles").replace("sabado","sábado")
    return f"¿A qué {day} te refieres? Indica la fecha con día, mes y año."


def _valid_day(value):
    if not value[0].isdigit():
        return True
    return explicit_date(value) is not None


def _matches_crf_date(prediction, match):
    entities = prediction.get("entities")
    if prediction.get("entity_source") != "crf" or not isinstance(entities, list) or len(entities) != 1:
        return False
    entity = entities[0]
    start, end = match.span(1)
    return (isinstance(entity, dict) and type(entity.get("start")) is int and type(entity.get("end")) is int
            and entity == {"label": "DATE", "start": start, "end": end, "text": match[1]})


def interpret(text: str, model: Path) -> dict:
    predictor = None

    def infer(directory, part):
        nonlocal predictor
        if predictor is None:
            from .weak_training import turn_predictor
            predictor = turn_predictor(model)
        return predictor(directory, part)

    # Keep previews on the same selected predictor as the rest of the turn.
    # A baseline installation does not include the optional hybrid CRF.
    return _interpret(text, model, infer, previewer=partial(preview_text, infer=infer))


def _interpret(text, model, infer, previewer=preview_text, *, dialogue=None, verify_dates=None):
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
            for index, (start, end) in enumerate(spans):
                unquoted_segment = masked[start:end]
                rejection = dialogue_kind(unquoted_segment) == 'REJECT_ACTION'
                dependent = index > 0 and (_REFERENCE.search(unquoted_segment) or _BATCH_REFERENCE.search(unquoted_segment))
                if rejection or dependent:
                    return {'status':'clarification_required',
                            'questions':['¿A qué cita o propuesta se refiere cada instrucción?']}
            steps = []
            for start, end in spans:
                result = _interpret(text[start:end], model, infer, previewer, dialogue=dialogue,
                                    verify_dates=verify_dates)
                if result['status'] == 'unsupported':
                    return result
                steps.append({'start': start, 'end': end, 'result': result})
            return {'status': 'multiple', 'steps': steps}
        kind = dialogue_kind(text)
        if kind:
            prompt = "¿Puedes aclarar a qué cita o propuesta te refieres?"
            if dialogue:
                prediction = dialogue(text.strip())
                if prediction.get("status")=="experimental_candidate" and prediction.get("intent")==kind:
                    prompt = ("Para descartar una propuesta, usa el botón de descarte. La cita sigue sin cambios."
                              if kind=="REJECT_ACTION" else
                              "¿A qué cita corresponde ese dato? Incluye la instrucción original junto con la respuesta.")
            return {"status":"clarification_required","questions":[prompt]}
        if MISSING_OWN_AVAILABILITY_DAY.fullmatch(text.strip()):
            return {'status':'clarification_required','questions':['¿De qué día quieres ver tus citas para revisar tu disponibilidad?']}
        if MISSING_DAY.fullmatch(text.strip()):
            return {'status':'clarification_required','questions':['¿Qué día quieres consultar?']}
        weekday=weekday_question(masked)
        if weekday:
            return {"status":"clarification_required","questions":[weekday]}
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
        own_availability = OWN_AVAILABILITY.fullmatch(text)
        availability = own_availability or AVAILABILITY.fullmatch(text.strip())
        filtered = filtered_query(text.strip()) if not availability else None
        if filtered and (filtered['invalid_title'] or not filtered.get('date')):
            return {'status':'clarification_required','questions':[
                '¿Cuál es el título exacto de la cita?' if filtered['invalid_title'] else '¿Qué día quieres consultar?']}
        interval = next((m for pattern in RANGE_QUERY if (m := pattern.fullmatch(text.strip()))),None)
        query = availability or interval or DAY_QUERY.fullmatch(text.strip())
        if query or filtered:
            date_value = filtered['date'] if filtered else query[1]
            through = filtered.get('through') if filtered else interval[2] if interval else None
            if through:
                first, last = (explicit_date(v) for v in (date_value,through))
                if (not _valid_day(through) or not _valid_day(date_value) or
                        (first and last and first>last)):
                    return {'status':'clarification_required','questions':['Indica las fechas de inicio y fin en orden.']}
            if not _valid_day(date_value):
                return {'status':'clarification_required','questions':['Indica una fecha válida de tu agenda.']}
            prediction = infer(model, text)
            if not isinstance(prediction, dict) or prediction.get("status") != "experimental_candidate":
                return {"status": "unavailable", "questions": []}
            expected = "CHECK_AVAILABILITY" if availability else "QUERY_EVENTS"
            if prediction.get("intent") != expected:
                if through:
                    return {"status":"clarification_required","questions":["¿Quieres consultar tus citas en ese intervalo?"]}
                if own_availability:
                    return {"status": "clarification_required",
                            "questions": ["¿Quieres consultar tu disponibilidad para ese día?"]}
                prompt = ("¿Quieres consultar la disponibilidad de la agenda delegada para ese día?"
                          if availability else "¿Quieres consultar las citas de tu agenda para ese día?")
                return {"status": "clarification_required", "questions": [prompt]}
            if own_availability and not _matches_crf_date(prediction, own_availability):
                return {"status": "clarification_required",
                        "questions": ["¿Qué fecha exacta quieres consultar en tu agenda?"]}
            candidate = {"intent": expected, "dateText": date_value}
            if through:
                candidate["throughText"] = through
            if filtered:
                if filtered.get('title') is not None:
                    candidate['titleText'] = filtered['title']
                if filtered.get('priority') is not None:
                    candidate['priorityText'] = filtered['priority']
            return {"status": "candidate", "candidate": candidate}
        if _CREATE.match(text):
            # "Quiero una cita" need not contain the imperative recognized by
            # preannotation. A matching intent may ask a question, never act.
            prompt = simple_visit_question(text)
            if prompt and rules.get("intents") in ([], ["CREATE_EVENT"]) and not (
                    {"negative","multiple","out_of_scope"} & set(rules.get("flags", []))):
                prediction = infer(model, text)
                if not isinstance(prediction,dict) or prediction.get("status") != "experimental_candidate":
                    return {"status":"unavailable","questions":[]}
                if prediction.get("intent") != "CREATE_EVENT":
                    return {"status":"clarification_required","questions":["¿Quieres crear una cita?"]}
                return {"status":"clarification_required","questions":[prompt]}
            result = creation_candidate(text,model,infer=infer,dialogue=dialogue,verify_dates=verify_dates)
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
        questions = list(preview.questions) or ['¿Puedes precisar qué deseas hacer?']
        if questions in (['¿Qué deseas hacer con tu agenda?'], ['¿Puedes precisar qué deseas hacer?']):
            from .ari_guidance import guidance
            prompt = guidance(masked)
            if prompt:
                questions = [prompt]
        return {'status':'clarification_required','questions':questions}
    except (ValueError, TypeError, KeyError, RuntimeError, OSError, ImportError):
        return {'status':'unavailable','questions':['La interpretación local no está disponible.']}


def main(*, experimental_subwords=False, family_model=False, int8=False, quoted=False, refusals=False,
         dialogue=False, civil=False, short_titles=False):
    """Read one JSON object from stdin and write only one JSON object to stdout."""
    try:
        from .auto_pipeline import current_model
        from .owner_approval import local_directory
        payload=json.load(sys.stdin)
        if not isinstance(payload,dict) or set(payload)!={'text'} or not isinstance(payload['text'],str):
            result={'status':'clarification_required','questions':['Se requiere un texto de agenda.']}
        elif rejects_request(payload['text']):
            result={'status':'unsupported','questions':[REFUSAL]}
        elif experimental_subwords or family_model or int8 or quoted or refusals or dialogue or civil:
            from .subword_turn import interpret_subwords
            result=interpret_subwords(payload['text'], local_directory()/'weak', family_model=family_model,
                                      int8=int8,quoted=quoted,refusals=refusals,dialogue=dialogue,civil=civil,
                                      short_titles=short_titles)
        else:
            result=interpret(payload['text'],current_model(local_directory()/'weak'))
    except (ValueError, TypeError, KeyError, RuntimeError, OSError, ImportError):
        result={'status':'unavailable','questions':['La interpretación local no está disponible.']}
    sys.stdout.write(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n')


if __name__=='__main__': main()
