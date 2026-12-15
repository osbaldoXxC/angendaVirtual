"""Literal token context used identically at CRF training and inference."""
import re

from .baselines import CrfBaselineConfig, _features, _validate_bio
from .bio_alignment import bio_ids_to_spans
from .tokenizers import TokenSpan, _tokens


PROFILE = "spanish-context-v1"
TEMPORAL = "spanish-temporal-v2"
PHRASES = "spanish-phrases-v2"
INTERVALS = "spanish-intervals-v1"
BOUNDS = "spanish-bounds-v1"
SHORT_TITLES = "spanish-short-titles-v1"
PROFILES = (PROFILE,TEMPORAL,PHRASES,INTERVALS,BOUNDS,SHORT_TITLES)
CONFIG = CrfBaselineConfig(2, 2, 3, .1, .1, 40, True)
_MONTHS = frozenset("enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split())
_DAYS = frozenset("lunes martes miércoles jueves viernes sábado domingo hoy mañana ayer".split())
_BUSY = frozenset("libre ocupado ocupada disponible indisponible".split())
_HOURS = frozenset("hora horas minuto minutos tarde noche mediodía medianoche media cuarto".split())
_BOUNDARY = frozenset((",", ";", ":", ".", "?", "!"))
_QUOTES = re.compile(r'"[^"\r\n]+"|«[^»\r\n]+»|“[^”\r\n]+”')


def tokens_of(text):
    return tuple(TokenSpan(word,start,end,1) for word,start,end in _tokens(text,"word"))


def _shape(word):
    if word.isdecimal():
        return "year" if len(word)==4 else "number"
    if word in _MONTHS:
        return "month"
    if word in _DAYS:
        return "day"
    if word in _BUSY:
        return "availability"
    if word in _HOURS:
        return "time"
    if word in ("agenda","calendario"):
        return "calendar"
    return word if not word.isalnum() else "word"


def features(text, tokens, intent):
    """Only the utterance and the proposed intent are available at inference."""
    if not tokens or not isinstance(intent,str) or not intent:
        raise ValueError("Missing utterance or intent")
    words = [t.text.casefold() for t in tokens]
    shapes = [_shape(w) for w in words]
    quotes = [m.span() for m in _QUOTES.finditer(text)]
    result = []
    for i, token in enumerate(tokens):
        entry = _features(tokens,i,CONFIG)
        entry["intent"] = intent
        entry["conditioned_word"] = intent + "/" + words[i]
        entry["quoted"] = any(a < token.start and token.end < b for a,b in quotes)
        for j in range(max(0,i-2),min(i+3,len(tokens))):
            entry["class"+str(j-i)] = shapes[j]
            if j!=i:
                entry["lower"+str(j-i)] = words[j]
        left = " ".join(words[max(i-2,0):i])
        right = " ".join(words[i+1:i+3])
        entry["left_context"] = left
        entry["right_context"] = right
        entry["after_separator"] = i>0 and words[i-1] in _BOUNDARY
        entry["before_separator"] = i+1<len(tokens) and words[i+1] in _BOUNDARY
        entry["conditioned_previous"] = intent + "/" + (words[i-1] if i else "^")
        entry["conditioned_next"] = intent + "/" + (words[i+1] if i+1<len(tokens) else "$")
        result.append(entry)
    return result


def profile_features(text,tokens,intent,profile):
    if profile not in PROFILES:
        raise ValueError("Unknown feature profile")
    if profile==PROFILE:
        return features(text,tokens,intent)
    from .temporal_features import features as time_features
    times = time_features(text,tokens)
    if profile==SHORT_TITLES:
        from .short_title_features import short_title_features
        return short_title_features(text,tokens,intent,times)
    if profile==BOUNDS:
        from .interval_features import bounded_features
        return bounded_features(text,tokens,intent,times)
    if profile==INTERVALS:
        from .interval_features import interval_features
        return interval_features(text,tokens,intent,times)
    if profile==PHRASES:
        from .phrase_features import phrase_features
        return phrase_features(text,tokens,intent,times)
    result = features(text,tokens,intent)
    for item,time in zip(result,times,strict=True):
        item.update({"temporal/"+key:value for key,value in time.items()})
    return result


def extract(tagger, text, intent, tags, *, profile=PROFILE):
    if intent=="OUT_OF_SCOPE":
        return ()
    tokens = tokens_of(text)
    labels = tagger.tag(profile_features(text,tokens,intent,profile))
    if len(labels)!=len(tokens):
        raise ValueError("Incomplete token prediction")
    _validate_bio(labels,frozenset(tags))
    return bio_ids_to_spans(text,tokens,[tags[t] for t in labels],tags)
