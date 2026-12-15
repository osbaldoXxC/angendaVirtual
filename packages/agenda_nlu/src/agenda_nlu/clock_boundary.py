"""Conservative literal clock-boundary repair for existing creation frames."""
import re

from .bio_alignment import EntitySpan
from .literal_bio import VERSION, _AMBIGUOUS, _CREATE, _DATE, literal_entities
from .scope_policy import rejects_request

_CLOCK = re.compile(
    rf"\s*(?:crea|{_CREATE})\s+(?P<prefix>[^.!?;:,¿¡]+?)\s+"
    r"(?P<clock>(?P<head>a\s+las?\s+(?:1[0-2]|0?[1-9]))\s+en\s+punto\s+"
    r"(?P<daypart_phrase>de\s+la\s+(?P<daypart>mañana|tarde|noche)))\s*[.!?]?\s*",
    re.I,
)
_CONNECTOR = re.compile(r"\b(?:y|e|u|aunque|sino|además|despu[eé]s|tambi[eé]n)\b", re.I)
_ANOTHER_CLOCK = re.compile(r"\ba\s+las?\s+", re.I)
_CALENDAR_DAY = re.compile(_DATE, re.I)
_DAYPART_PREFIX = re.compile(r"\b(?:de|por|en|durante)\s+la\s+$", re.I)
_QUOTES = frozenset("\"'`«»“”‘’„‟‹›")


def refine_clock(text: str, frame: dict) -> dict:
    """Extend the model's sole corroborated TIME, or return the original frame."""
    if (not isinstance(frame, dict) or not isinstance(text, str)
            or not 0 < len(text) <= 512 or "\n" in text or "\r" in text
            or frame.get("status") != "experimental_candidate" or frame.get("intent") != "CREATE_EVENT"
            or not isinstance(frame.get("entities"), list)):
        return frame

    match = _CLOCK.fullmatch(text)
    if (not match or _QUOTES.intersection(text) or _AMBIGUOUS.search(text)
            or _CONNECTOR.search(text) or _ANOTHER_CLOCK.search(match["prefix"]) or rejects_request(text)):
        return frame

    entities = frame["entities"]
    spans = []
    for entity in entities:
        if not isinstance(entity, dict):
            return frame
        label, start, end = entity.get("label"), entity.get("start"), entity.get("end")
        if (not isinstance(label, str) or type(start) is not int or type(end) is not int
                or not 0 <= start < end <= len(text) or entity.get("text") != text[start:end]):
            return frame
        spans.append(EntitySpan(start, end, label))

    clock_start, clock_end = match.span("clock")
    old_time = EntitySpan(*match.span("head"), "TIME")
    if [span for span in spans if span.entity_type in {"TIME", "END_TIME"}] != [old_time]:
        return frame
    overlaps = [
        span for span in spans
        if span != old_time and span.start < clock_end and clock_start < span.end
    ]
    if overlaps:
        morning = match["daypart"].lower() == "mañana"
        spurious = {EntitySpan(*match.span(group), "DATE") for group in ("daypart", "daypart_phrase")}
        earlier_dates = [
            span for span in spans
            if span.entity_type in {"DATE", "WEEKDAY"} and span.end <= clock_start
            and _CALENDAR_DAY.fullmatch(text[span.start:span.end])
            and not _DAYPART_PREFIX.search(text[:span.start])
        ]
        if not morning or len(earlier_dates) != 1 or len(overlaps) != 1 or overlaps[0] not in spurious:
            return frame

    new_time = EntitySpan(clock_start, clock_end, "TIME")
    updated_spans = [new_time if span == old_time else span for span in spans if span not in overlaps]
    try:
        rebuilt = literal_entities(text, updated_spans)
    except ValueError:
        return frame
    clock = next(entity for entity in rebuilt if entity["label"] == "TIME")
    refined = [
        dict(entity, **clock) if span == old_time else entity
        for entity, span in zip(entities, spans) if span not in overlaps
    ]
    return dict(frame, entities=refined, entity_source=VERSION, rule="literal_clock_boundary_v1")
