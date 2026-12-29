"""Opt-in development repairs, preserving the established clock strategy."""
import re

from .bio_alignment import EntitySpan
from .clock_turn import refined
from .courtesy_boundary import refine_courtesy
from .literal_bio import VERSION, _AMBIGUOUS, _CREATE, literal_entities
from .scope_policy import rejects_request

_CREATE_MORNING = re.compile(rf"\s*(?:crea|{_CREATE})\s+(?P<title>[\wáéíóúüñ]+(?:\s+[\wáéíóúüñ]+){{0,11}})\s+(?P<date>mañana)\b", re.I)
_READ = re.compile(r"\s*quiero\s+ver\s+el\s+evento\s+(?P<reference>[\wáéíóúüñ]+(?:\s+[\wáéíóúüñ]+){0,7})\s*[.!?]?\s*", re.I)
_UNSAFE = re.compile(r"\b(?:y|e|u|aunque|sino|además|después|también|hoy|mañana|ayer|para|en|a|de|las?)\b", re.I)
_QUOTES = frozenset("\"'`«»“”‘’„‟‹›")


def _valid(text, frame):
    if (not isinstance(text, str) or not 0 < len(text) <= 512 or '\n' in text or '\r' in text
            or _QUOTES.intersection(text) or _AMBIGUOUS.search(text) or rejects_request(text)
            or not isinstance(frame, dict) or frame.get('status') != 'experimental_candidate'
            or not isinstance(frame.get('entities'), list)):
        return False
    try:
        spans = [EntitySpan(e['start'], e['end'], e['label']) for e in frame['entities']]
        return all(type(s.start) is int and type(s.end) is int and
                   text[s.start:s.end] == e['text'] for e, s in zip(frame['entities'], spans)) and bool(
                       literal_entities(text, spans) == frame['entities'] or not spans)
    except (KeyError, TypeError, ValueError):
        return False


def refine_request(text, frame, primary, specialist):
    """Repair only corroborated, representable literal spans; never create an action."""
    frame = refine_courtesy(text, frame)
    if not all(_valid(text, value) for value in (frame, primary, specialist)):
        return frame
    match = _CREATE_MORNING.match(text)
    if (match and frame.get('intent') == primary.get('intent') == specialist.get('intent') == 'CREATE_EVENT'
            and primary.get('entity_source') == specialist.get('entity_source') == 'crf'
            and not _UNSAFE.search(match['title']) and not re.search(r'[.!?;:,¿¡]', text[:match.end()])):
        date = EntitySpan(*match.span('date'), 'DATE')
        def has_date(value):
            return any((e['label'], e['start'], e['end']) == (date.entity_type, date.start, date.end)
                       for e in value['entities'])
        if all(has_date(v) for v in (frame, primary, specialist)) and not any(
                e['label'] == 'EVENT_TITLE' or e['start'] < match.end('title') and e['end'] > match.start('title')
                for v in (frame, primary, specialist) for e in v['entities']):
            try:
                title = literal_entities(text, [EntitySpan(*match.span('title'), 'EVENT_TITLE')])[0]
                rebuilt = [title, *frame['entities']]
                literal_entities(text, [EntitySpan(e['start'], e['end'], e['label']) for e in rebuilt])
                return dict(frame, entities=rebuilt, entity_source=VERSION, rule='literal_request_title_v1')
            except ValueError:
                pass
    match = _READ.fullmatch(text)
    if (match and not _UNSAFE.search(match['reference']) and
            frame.get('intent') == primary.get('intent') == specialist.get('intent') == 'QUERY_EVENTS'
            and frame.get('entity_source') == primary.get('entity_source') == specialist.get('entity_source') == 'crf'):
        expected = literal_entities(text, [EntitySpan(*match.span('reference'), 'EVENT_REFERENCE')])
        if not frame['entities'] and not primary['entities'] and specialist['entities'] == expected:
            return dict(frame, entities=expected, entity_source=VERSION, rule='literal_request_read_v1')
    return frame


def request_strategy(models):
    directory, predict = refined(models)
    def wrapped(selected, text):
        frame = predict(selected, text)
        if frame.get('status') != 'experimental_candidate' or frame.get('intent') not in {'CREATE_EVENT', 'QUERY_EVENTS'}:
            return frame
        primary_dir, primary = models['primary']
        specialist_dir, specialist = models['creation']
        return refine_request(text, frame, primary(primary_dir, text), specialist(specialist_dir, text))
    return directory, wrapped
