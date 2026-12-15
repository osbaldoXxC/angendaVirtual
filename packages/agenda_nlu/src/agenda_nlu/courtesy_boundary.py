"""Repair a terminal courtesy formula absorbed into a creation location."""
import re

from .bio_alignment import EntitySpan
from .literal_bio import VERSION, _AMBIGUOUS, _CREATE, _SAY, literal_entities
from .scope_policy import rejects_request

_CREATION_START = re.compile(rf"\s*{_SAY}(?:crea|{_CREATE})\b\s+", re.I)
_DISQUALIFIER = re.compile(r"\b(?:y|e|u|aunque|sino|además|despu[eé]s|tambi[eé]n|jamás|tampoco)\b", re.I)
_QUOTES = frozenset("\"'`«»“”‘’„‟‹›")
_CLAUSE_MARK = re.compile(r"[.!?;¿¡,]|(?<!\d):|:(?!\d)")
_LOCATION_CUE = re.compile(r"\ben\s+\Z", re.I)
_FINAL_PUNCTUATION = re.compile(r"\s*[.!?]?\s*")
_COURTESY = re.compile(r"(?:[ \t]*(?P<comma>,)[ \t]*|[ \t]+)(?:porfa|por[ \t]+favor)\Z")
# Without a comma, an unrecognized place can itself end in these words.
_GENERIC_LOCATION = re.compile(
    r"(?:la\s+)?(?:recepción|entrada\s+principal|"
    r"oficina(?:\s+de\s+(?:seguros|administración|ventas|recursos\s+humanos))?|"
    r"sala\s+de\s+(?:espera|reuniones|juntas))"
)


def refine_courtesy(text: str, frame: dict) -> dict:
    """Trim a corroborated courtesy suffix and preserve every other field."""
    if (not isinstance(frame, dict) or not isinstance(text, str) or not 0 < len(text) <= 512
            or "\n" in text or "\r" in text or frame.get("status") != "experimental_candidate"
            or frame.get("intent") != "CREATE_EVENT" or not isinstance(frame.get("entities"), list)):
        return frame

    creation = _CREATION_START.match(text)
    if (not creation or _QUOTES.intersection(text) or _AMBIGUOUS.search(text)
            or _DISQUALIFIER.search(text) or rejects_request(text)):
        return frame

    entities = frame["entities"]
    spans = []
    for entity in entities:
        if not isinstance(entity, dict):
            return frame
        label, start, end = entity.get("label"), entity.get("start"), entity.get("end")
        if (not isinstance(label, str) or type(start) is not int or type(end) is not int
                or not 0 <= start < end <= len(text) or text[start:end] != entity.get("text")):
            return frame
        spans.append(EntitySpan(start, end, label))

    locations = [span for span in spans if span.entity_type == "LOCATION"]
    if len(locations) != 1:
        return frame
    location = locations[0]
    suffix = _COURTESY.search(text[location.start:location.end])
    cue = _LOCATION_CUE.search(text[:location.start])
    if (not suffix or not _FINAL_PUNCTUATION.fullmatch(text[location.end:])
            or not cue or cue.start() <= creation.end()):
        return frame

    end = location.start + suffix.start()
    place = text[location.start:end]
    if (not place or place != place.strip() or _CLAUSE_MARK.search(text[creation.end():end])
            or suffix["comma"] is None and not _GENERIC_LOCATION.fullmatch(place)):
        return frame

    shortened = EntitySpan(location.start, end, "LOCATION")
    try:
        literal_entities(text, spans)
        rebuilt = literal_entities(text, [shortened if span == location else span for span in spans])
    except ValueError:
        return frame

    literal = next(entity for entity in rebuilt if entity["label"] == "LOCATION")
    refined = [dict(entity, **literal) if span == location else entity for entity, span in zip(entities, spans)]
    return dict(frame, entities=refined, entity_source=VERSION, rule="literal_courtesy_v1")
