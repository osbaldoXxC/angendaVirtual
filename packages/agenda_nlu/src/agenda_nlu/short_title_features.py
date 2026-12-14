"""Soft boundary cues for short initial creation phrases, with no role decisions."""
import re
import unicodedata

from .interval_features import bounded_features

_START = re.compile(r'^\s*(?:por\s+favor,?\s+)?(?:crea|agenda|ag[eé]ndame|programa|reserva)\s+'
                    r'(?:una\s+cita\s+titulada\s+)?',re.I)
_QUOTES = re.compile(r'"[^"\r\n]*"|«[^»\r\n]*»|“[^”\r\n]*”')
_DAY_KEYS = ('temporal_absolute','temporal_relative','temporal_weekday')
_STOP = frozenset(('para','en','modalidad','dirección','direccion','motivo','lugar','con','sin',
                   'durante','hasta','desde','y','o','a',',',';','.','?','!','«','»','“','”','"'))


def short_title_features(text,tokens,intent,times):
    """Extend bounds cues with a short opening phrase before a literal day.

    The cues encode structure only; the CRF learns labels from train examples.
    Quoted titles, missing days and ambiguous clauses receive no opening cue.
    """
    result=bounded_features(text,tokens,intent,times)
    if intent!='CREATE_EVENT':
        return result
    prefix=_START.match(text)
    if not prefix or _QUOTES.match(text,prefix.end()):
        return result
    start=next((i for i,token in enumerate(tokens) if token.start==prefix.end()),None)
    if start is None:
        return result
    end=start
    while end<len(tokens):
        word=tokens[end].text.casefold()
        if times[end].get('temporal_quoted')=='yes' or any(key in times[end] for key in _DAY_KEYS):
            break
        if word in ('el','del') and end+1<len(tokens) and any(key in times[end+1] for key in _DAY_KEYS):
            break
        if word in _STOP or not all(unicodedata.category(char)[0] in 'LMN' for char in tokens[end].text):
            return result
        end+=1
    if end==len(tokens) or not 1<=end-start<=4:
        return result
    day_index=end+1 if tokens[end].text.casefold() in ('el','del') else end
    if day_index>=len(tokens) or not any(key in times[day_index] for key in _DAY_KEYS):
        return result
    size='one' if end-start==1 else 'short'
    for i in range(start,end):
        edge='single' if size=='one' else 'first' if i==start else 'last' if i==end-1 else 'inside'
        result[i].update(opening_phrase=size,opening_edge=edge,
                         opening_context=intent+'/'+size+'/'+edge)
    return result
