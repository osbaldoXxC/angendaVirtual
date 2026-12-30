"""Literal temporal cues for CRF features, without temporal resolution or labels."""
import re

_MONTH = r'(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)'
_WEEKDAY = r'(?:lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo)'
_NUMBER = (r'(?:\d{1,3}|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|'
           r'trece|catorce|quince|dieciséis|dieciseis|diecisiete|dieciocho|diecinueve|veinte|'
           r'veinti\w+|treinta|cuarenta|cincuenta)')
_BOUND_LEFT = r'(?<!\w)'
_BOUND_RIGHT = r'(?!\w)'
_FLAGS = re.IGNORECASE
_QUOTES = re.compile(r'"[^"\r\n]*"|«[^»\r\n]*»|“[^”\r\n]*”|\'[^\'\r\n]*\'')
_DURATION = re.compile(_BOUND_LEFT + rf'(?:{_NUMBER}\s+(?:horas?|minutos?)'
                       rf'(?:\s+y\s+(?:(?:{_NUMBER}\s+minutos?)|media|cuarto))?|'
                       r'(?:media|un cuarto de)\s+hora)' + _BOUND_RIGHT, _FLAGS)
_ABSOLUTE = re.compile(_BOUND_LEFT + rf'(?:\d{{4}}-\d{{2}}-\d{{2}}|\d{{1,2}}\s+de\s+{_MONTH}'
                       r'(?:\s+(?:de(?:l)?\s+)?\d{4})?)' + _BOUND_RIGHT, _FLAGS)
_RELATIVE = re.compile(_BOUND_LEFT + rf'(?:pasado\s+mañana|anteayer|ayer|hoy|mañana|'
                       rf'(?:dentro\s+de|en|hace)\s+{_NUMBER}\s+(?:días?|semanas?|meses?))'
                       + _BOUND_RIGHT, _FLAGS)
_DAY = re.compile(_BOUND_LEFT + rf'(?:(?:este|esta|próximo|próxima|proximo|proxima|'
                  rf'pasado|pasada|siguiente)\s+)?{_WEEKDAY}'
                  r'(?:\s+(?:entrante|pasado|pr[oó]ximo|siguiente))?' + _BOUND_RIGHT, _FLAGS)
_CLOCK = re.compile(_BOUND_LEFT + r'(?:[01]?\d|2[0-3]):[0-5]\d' + _BOUND_RIGHT, _FLAGS)
_SPOKEN = re.compile(_BOUND_LEFT + rf'(?:a\s+las?|de\s+las?|entre\s+las?|hasta\s+las?|y\s+las?)\s+'
                     rf'(?P<time>{_NUMBER}(?:\s+y\s+(?:media|cuarto|{_NUMBER}))?'
                     r'(?:\s+(?:de|por)\s+la\s+(?:mañana|tarde|noche))?)' + _BOUND_RIGHT, _FLAGS)
_NOON = re.compile(_BOUND_LEFT + r'(?:mediodía|mediodia|medianoche)' + _BOUND_RIGHT, _FLAGS)


def features(text, tokens):
    """Return one categorical feature dictionary per code-point-offset token.

    Mention cues are lexical, not validated dates or output labels. Quotes are
    masked, relative expressions are not resolved, and absent years stay absent.
    """
    if not isinstance(text, str):
        raise TypeError('Expected text')
    previous = 0
    for token in tokens:
        if (type(token.start) is not int or type(token.end) is not int or
                not previous <= token.start < token.end <= len(text) or
                text[token.start:token.end] != token.text):
            raise ValueError('Invalid Unicode token offsets')
        previous = token.end
    quotes = [m.span() for m in _QUOTES.finditer(text)]
    masked = _QUOTES.sub(lambda m: ' '*len(m.group()), text)
    spans = []
    durations = [m.span() for m in _DURATION.finditer(masked)]
    for start,end in durations:
        spans.append(('duration',start,end,'none'))
    for kind, pattern in (('absolute',_ABSOLUTE),('relative',_RELATIVE),('weekday',_DAY)):
        spans.extend((kind,m.start(),m.end(),'none') for m in pattern.finditer(masked))
    clocks = [(m.start(),m.end()) for pattern in (_CLOCK,_NOON) for m in pattern.finditer(masked)]
    clocks.extend(m.span('time') for m in _SPOKEN.finditer(masked)
                  if not any(a < m.end('time') and m.start('time') < b for a,b in clocks))
    clocks = sorted(set((a,b) for a,b in clocks if not any(a < end and start < b for start,end in durations)))
    # In a spoken clock "de la mañana" qualifies the hour.
    spans = [(kind,a,b,pos) for kind,a,b,pos in spans if kind!='relative' or
             not any(left<=a and b<=right for left,right in clocks)]
    for index,(start,end) in enumerate(clocks):
        before = masked[max(0,start-30):start].casefold()
        end_cue = bool(re.search(r'\bhasta(?:\s+las?)?\s*$',before))
        if index:
            prior = clocks[index-1][1]
            between = masked[prior:start].casefold()
            end_cue = end_cue or bool(re.fullmatch(r'\s*(?:a|hasta|y)(?:\s+las?)?\s*',between))
        spans.append(('clock',start,end,'end' if end_cue else 'unspecified'))
    output = [dict(temporal_quoted='yes' if any(a <= token.start and token.end <= b for a,b in quotes) else 'no')
              for token in tokens]
    for kind,start,end,position in spans:
        indices = [i for i,t in enumerate(tokens) if start <= t.start and t.end <= end]
        for n,i in enumerate(indices):
            edge = 'single' if len(indices)==1 else 'start' if n==0 else 'end' if n==len(indices)-1 else 'middle'
            output[i]['temporal_'+kind] = edge
            if kind == 'clock':
                output[i]['temporal_clock_range'] = position
    for i, token in enumerate(tokens):
        output[i]['temporal_previous'] = tokens[i-1].text.casefold() if i else '^'
        output[i]['temporal_next'] = tokens[i+1].text.casefold() if i+1<len(tokens) else '$'
    return output
