"""Literal priority wrapper for already validated creation candidates."""
import re

from .civil_candidate import civil_candidate
from .creation_candidate import CreationResult, creation_candidate
from .pilot import annotate
from .scope_policy import REFUSAL, rejects_request
from .semantic_catalog import load_catalog

_QUOTED = re.compile(r'"[^"\r\n]*"|«[^»\r\n]*»|“[^”\r\n]*”')
_PRIORITY = re.compile(r'\bprioridad\b', re.I)
_SUFFIX = re.compile(r'\s+con\s+prioridad\s+(?P<priority>baja|normal|alta|urgente)\.?$',re.I)
_QUESTION = '¿Puedes indicar una sola prioridad: baja, normal, alta o urgente?'


def prioritized_creation(text, model, *, infer, dialogue=None, verify_dates=None):
    """Apply only a final literal priority to a fully validated creation draft."""
    if not isinstance(text,str) or not text.strip() or not callable(infer):
        return CreationResult('invalid')
    if rejects_request(text):
        return CreationResult('unsupported',questions=(REFUSAL,))
    if len(text)>512 or '\n' in text or '\r' in text:
        return CreationResult('invalid')
    masked = _QUOTED.sub(lambda match:' '*len(match.group()),text)
    occurrences=list(_PRIORITY.finditer(masked))
    suffix=_SUFFIX.search(text) if occurrences else None
    if occurrences and (len(occurrences)!=1 or suffix is None or
                        not (suffix.start()<=occurrences[0].start()<suffix.end())):
        return CreationResult('clarification_required',questions=(_QUESTION,))
    base=text[:suffix.start()] if suffix else text
    result=civil_candidate(base,model,infer=infer,verify_dates=verify_dates)
    if result is None:
        result=creation_candidate(base,model,infer=infer,dialogue=dialogue)
    if not suffix or result.status!='candidate':
        return result
    candidate=result.candidate
    if (not isinstance(candidate,dict) or candidate.get('intent')!='CREATE_EVENT' or
            not isinstance(candidate.get('entities'),list) or
            any(not isinstance(entity,dict) or entity.get('label')=='PRIORITY' or
                type(entity.get('end')) is not int or entity['end']>len(base)
                for entity in candidate['entities'])):
        return CreationResult('clarification_required',questions=(_QUESTION,))
    start,end=suffix.span('priority')
    entities=[dict(entity) for entity in candidate['entities']]
    entities.append(dict(label='PRIORITY',value=text[start:end],start=start,end=end))
    try:
        annotate(text,entities,load_catalog())
    except (ValueError,TypeError,KeyError):
        return CreationResult('clarification_required',questions=(_QUESTION,))
    return CreationResult('candidate',candidate={**candidate,'entities':entities})
