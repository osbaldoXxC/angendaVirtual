"""Spanish phrase boundaries as soft CRF features. No slot values or labels are assigned."""
import re

from .baselines import _features, CrfBaselineConfig


_WINDOW = CrfBaselineConfig(1,2,3,.1,.1,40,True)
_COMMANDS = {
    "write": "agenda agéndame agendar programa programar reserva reservar crea crear aparta apartar "
             "registra registrar anota anótame apunta añade agrega agregar incluye organiza pon",
    "move": "mueve cambia traslada pasa aplaza pospone adelanta reprograma pospón retrasa recorre",
    "find": "busca localiza encuentra muestra muéstrame consulta revisa enseña enséñame",
    "edit": "modifica actualiza corrige reemplaza edita establece",
    "finish": "elimina borra completa cancela restaura comparte retira",
}
_VERBS = {word:category for category,verbs in _COMMANDS.items() for word in verbs.split()}
_FIELD = {
    "place":"lugar localización ubicación sede sitio recinto",
    "title":"título titulada titulado llamada llamado",
    "reason":"motivo propósito razón finalidad",
    "address":"dirección domicilio",
    "channel":"modalidad plataforma",
    "calendar":"agenda calendario",
}
_FIELDS = {word:category for category,names in _FIELD.items() for word in names.split()}
_ARTICLE = frozenset("el la los las un una mi mis esta este esa ese".split())
_OBJECT = frozenset("cita evento reunión actividad entrevista turno sesión compromiso encuentro consulta".split())
_SKIP = frozenset("a al de del en entre por para con desde hasta como".split())
_CONNECTORS = frozenset("para a al con que entre hasta en desde por y o".split())
_PUNCTUATION = frozenset(",;:.¿?¡!«»“”\"")
_TIME = ("absolute","relative","weekday","clock","duration")


def _kind(entry):
    return next((k for k in _TIME if "temporal_"+k in entry),None)


def _markers(words, times):
    """Recognize lexical and structural cues using only the original token sequence."""
    markers = []
    for index,(word,timing) in enumerate(zip(words,times,strict=True)):
        last = words[index-1] if index else ""
        if word in _PUNCTUATION:
            marker = word
        elif timing["temporal_quoted"]=="yes":
            marker = "quote"
        elif _kind(timing):
            marker = "time"
        elif word in _VERBS and last not in _ARTICLE and last not in ("de","del"):
            marker = "verb/"+_VERBS[word]
        elif word in _FIELDS:
            marker = "field/"+_FIELDS[word]
        elif word in _CONNECTORS:
            marker = "prep/"+word
        elif word in _ARTICLE and index+1<len(times) and _kind(times[index+1]):
            marker = "article/time"
        else:
            marker = ""
        markers.append(marker)
    return markers


def phrase_features(text,tokens,intent,times):
    words = [t.text.casefold() for t in tokens]
    markers = _markers(words,times)
    result = []
    for i,(word,timing) in enumerate(zip(words,times,strict=True)):
        row = _features(tokens,i,_WINDOW)
        row["intent"] = intent
        row["object"] = word in _OBJECT
        row["article"] = word in _ARTICLE
        row["linker"] = word in _SKIP
        row["infinitive"] = bool(re.fullmatch(r"\w{2,}(?:ar|er|ir)",word))
        row["marker"] = markers[i] or "content"
        row["left_marker"] = markers[i-1] if i else "^"
        row["right_marker"] = markers[i+1] if i+1<len(words) else "$"
        row["quoted"] = timing["temporal_quoted"]=="yes"
        kind = _kind(timing)
        if kind:
            edge = timing["temporal_"+kind]
            row["kind"] = kind
            row["edge"] = edge
            row["kind_edge"] = kind+"/"+edge
            row["time_edge"] = ("day" if kind in _TIME[:3] else kind)+"/"+edge
            if kind=="clock":
                row["clock_position"] = timing["temporal_clock_range"]
        result.append(row)
    # Share the opening cue across a phrase. The CRF can learn how a noun
    # phrase changes role after commands, field names and prepositions.
    start = 0
    while start<len(tokens):
        if markers[start] and markers[start]!="quote":
            start+=1
            continue
        end = start+1
        while end<len(tokens) and markers[end]==markers[start]:
            end+=1
        left = start-1
        if left>=1 and words[left] in (":","de","a","del","como") and words[left-1] in _FIELDS:
            left-=1
        opener = markers[left] if left>=0 else "^"
        closer = markers[end] if end<len(tokens) else "$"
        for i in range(start,end):
            edge = "first" if i==start else "inside"
            result[i].update(opener=opener,closer=closer,phrase_edge=edge,phrase_last=i==end-1,
                             anchored=edge+"/"+opener,contextual=intent+"/"+edge+"/"+opener,
                             quoted_edge=(intent+"/"+edge) if markers[start]=="quote" else "none")
        start = end
    return result
