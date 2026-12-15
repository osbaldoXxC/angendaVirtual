"""Development-only literal Spanish spans. No IDs, resolved dates or actions."""
from collections import Counter
from functools import lru_cache
import re

from .bio_alignment import EntitySpan, bio_ids_to_spans, spans_to_bio_ids
from .context_entities import tokens_of
from .dictated_creation import dialogue_kind
from .experimental_cli import _segments
from .scope_policy import rejects_request
from .semantic_catalog import load_catalog
from .temporal_features import _MONTH, _WEEKDAY, _NUMBER

VERSION = "literal-bio-es-v2"
_SAY = r"(?:oye,?\s+|porfa,?\s+|por\s+favor,?\s+)?"
_LABEL = r"[\wáéíóúüñ]+(?:\s+[\wáéíóúüñ]+){0,11}?"
_DATE = (rf"(?:(?:[0-9]{{1,2}}|(?:primer|último)\s+día)\s+de\s+{_MONTH}(?:\s+de\s+[0-9]{{4}})?|"
         rf"hoy|mañana|pasado\s+mañana|ayer|dentro\s+de\s+{_NUMBER}\s+(?:días|semanas)|"
         rf"(?:(?:este|próximo|siguiente)\s+)?{_WEEKDAY}(?:\s+(?:entrante|próximo|pasado|siguiente|que\s+viene))?)")
_CLOCK = (r"(?:(?:[01]?[0-9]|2[0-3]):[0-5][0-9]|mediodía|medianoche|"
          r"(?:una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)"
          r"(?:\s+y\s+(?:media|cuarto))?(?:\s+de\s+la\s+(?:mañana|tarde|noche))?)")
_DAY = rf"(?P<DATE>{_DATE})"
_HOUR = rf"(?:a\s+las?|al?)\s+(?P<TIME>{_CLOCK})"
_PLACE = rf"(?P<LOCATION>{_LABEL})"
_REF = rf"(?P<EVENT_REFERENCE>{_LABEL})"
_TITLE = rf"(?P<EVENT_TITLE>{_LABEL})"
_CREATE = (r"(?:anota|apunta|apúntame|agenda|agéndame|programa|registra|reserva|organiza|"
           r"pon(?:me)?\s+en\s+mi\s+agenda|añade\s+a\s+mi\s+agenda|hazme\s+un\s+espacio\s+para|"
           r"(?:quiero|quisiera)\s+(?:agendar|reservar|apartar))")
_READ = r"(?:busca|localiza|muéstrame|quiero\s+ver|cuándo\s+es|dónde\s+(?:es|figura))"
_MOVE = r"(?:mueve|pasa|pásame|aplaza|recorre|reprograma|reagenda)"
_CHANGE = r"(?:cambia|modifica|corrige)\s+(?:el\s+(?:lugar|sitio)|la\s+(?:sede|ubicación))"
_FREE = (r"(?:(?:dime|revisa|verifica|comprueba|checa)\s+si\s+)?"
         r"(?:(?:tengo|hay|queda|me\s+queda)\s+(?:un\s+)?(?:espacio|hueco|tiempo\s+libre)"
         r"|(?:tengo|hay)\s+disponibilidad)")
_SHAPES = (
    ("CREATE_EVENT", rf"(?:para\s+)?(?:el\s+)?{_DAY},?\s+(?:crea|{_CREATE})\s+{_TITLE}\s+{_HOUR}(?:\s+en\s+{_PLACE})?"),
    ("CHECK_AVAILABILITY", rf"{_FREE}\s+(?:para\s+)?(?:el\s+)?{_DAY}(?:\s+{_HOUR})?"),
    ("CHECK_AVAILABILITY", rf"(?:puedo\s+disponer\s+de|tengo\s+libres?)\s+las?\s+(?P<TIME>{_CLOCK})\s+(?:el\s+)?{_DAY}"),
    ("CREATE_EVENT", rf"{_CREATE}\s+{_TITLE}\s+(?:para\s+)?(?:el\s+)?{_DAY}(?:\s+{_HOUR})?(?:\s+en\s+{_PLACE})?"),
    ("UPDATE_EVENT", rf"{_CHANGE}\s+(?:de|del)\s+{_REF}(?:\s+(?:a|por)|:\s*ahora\s+será\s+en)\s+{_PLACE}"),
    ("UPDATE_EVENT", rf"(?:a|en)\s+{_REF}\s+(?:pon(?:le)?\s+(?:de|como)\s+(?:sede|lugar)|{_CHANGE}\s+por)\s+{_PLACE}"),
    ("RESCHEDULE_EVENT", rf"{_MOVE}\s+{_REF}\s+(?:al|para\s+el|hasta\s+el)\s+{_DAY}(?:\s+{_HOUR})?"),
    ("QUERY_EVENTS", rf"{_READ}\s+{_REF}\s+(?:previst[ao]\s+)?(?:para(?:\s+el)?|del|el)\s+{_DAY}"),
    ("QUERY_EVENTS", rf"{_READ}\s+{_REF}\s+(?:de|a)\s+las?\s+(?P<TIME>{_CLOCK})"),
    ("QUERY_EVENTS", rf"{_READ}\s+{_REF}\s+en\s+{_PLACE}"),
)
_PATTERNS = tuple((intent, re.compile(rf"\s*¿?{_SAY}{shape}\s*[.?!]?\s*", re.I)) for intent, shape in _SHAPES)
_AMBIGUOUS = re.compile(r'\b(?:no|ni|nunca|quizás?|tal\s+vez|pero|excepto|sin|o|luego|después|también)\b', re.I)
_NON_NAME = re.compile(
    r'\b(?:agenda|calendario|citas|eventos|hoy|mañana|ayer|entre|hasta|que|para|en|minutos?|horas?|a\s+las?)\b'
    r'|^(?:(?:una?|la|el|mi|esa?|esta?)\s+)?(?:cita|evento|reunión|sesión|junta)$', re.I)
_READ_TARGET = re.compile(r'\b(?:cita|sesión|reunión|taller|evento|ensayo|encuentro|consulta|clase|entrevista|junta)\b', re.I)
_INTERVAL = re.compile(r"\b(?:entre|de|desde)\s+(?:las?\s+)?(?P<start>(?:[01]?\d|2[0-3]):[0-5]\d)"
                       r"\s+(?:y|a|hasta)\s+(?:las?\s+)?(?P<end>(?:[01]?\d|2[0-3]):[0-5]\d)\b", re.I)


@lru_cache(maxsize=1)
def tags():
    result = {"O": 0}
    for name in sorted(load_catalog()["entities"]):
        for prefix in ("B-", "I-"):
            result[prefix+name] = len(result)
    return result


def literal_entities(text, mentions):
    """Round-trip spans through the same token boundaries and BIO inventory as fitting."""
    tokens = tokens_of(text)
    spans = tuple(sorted(mentions, key=lambda s: s.start))
    ids = spans_to_bio_ids(text, tokens, spans, tags())
    if bio_ids_to_spans(text, tokens, ids, tags()) != spans:
        raise ValueError("Literal span cannot be represented with the training BIO scheme")
    return [dict(label=e.entity_type, start=e.start, end=e.end, text=text[e.start:e.end]) for e in spans]


def shape(text):
    if (not isinstance(text, str) or not 0 < len(text) <= 512 or "\n" in text or "\r" in text
            or _AMBIGUOUS.search(text) or len(_segments(text) or ()) != 1 or rejects_request(text)):
        return None
    matches = []
    for intent, pattern in _PATTERNS:
        match = pattern.fullmatch(text)
        if match:
            groups = match.groupdict()
            name = groups.get("EVENT_TITLE") or groups.get("EVENT_REFERENCE")
            if (name and _NON_NAME.search(name) or
                    intent == "QUERY_EVENTS" and not _READ_TARGET.search(name) or
                    re.search(r'\b(?:agenda|calendario|mañana|hoy|luego)\b', groups.get("LOCATION") or "", re.I)):
                continue
            spans = [EntitySpan(*match.span(key), key) for key, value in match.groupdict().items() if value]
            matches.append((intent, literal_entities(text, spans)))
    return matches[0] if len(matches) == 1 else None


def interval(text, supplied):
    pair = list(_INTERVAL.finditer(text))
    if len(pair) != 1 or any(c in text for c in '"«»“”'):
        return None
    match = pair[0]
    times = [(e["start"], e["end"]) for e in supplied if e["label"] in ("TIME", "END_TIME")]
    if times != [match.span("start"), match.span("end")]:
        return None
    return literal_entities(text, [EntitySpan(e["start"], e["end"],
        "END_TIME" if (e["start"], e["end"]) == times[-1] else e["label"]) for e in supplied])


def refine(text, prediction):
    """A rule can disarm a mutation, never introduce one or override a refusal."""
    intent = prediction["intent"]
    if (prediction.get("status") != "experimental_candidate" or intent == "OUT_OF_SCOPE"
            or prediction.get("entity_source") != "crf"):
        return prediction
    supplied = prediction["entities"]
    if dialogue_kind(text) == "REJECT_ACTION" and intent == "CONFIRM_ACTION":
        return dict(status="experimental_candidate", intent="REJECT_ACTION", entities=[],
                    entity_source=VERSION, rule="explicit_rejection")
    if intent == "CONFIRM_ACTION" and dialogue_kind(text) != intent:
        return dict(status="unavailable", intent=intent, entities=[], rule="ambiguous_confirmation")
    if intent == "CHECK_AVAILABILITY" and not _AMBIGUOUS.search(text):
        entities = interval(text, supplied)
        if entities is not None and entities != supplied:
            return dict(prediction, entities=entities, entity_source=VERSION, rule="literal_interval")
    parsed = shape(text)
    if not parsed:
        return prediction
    kind, entities = parsed
    if kind != intent:
        if kind == "QUERY_EVENTS" and intent in {"CREATE_EVENT", "UPDATE_EVENT", "RESCHEDULE_EVENT"}:
            return dict(status="experimental_candidate", intent=kind, entities=entities,
                        entity_source=VERSION, rule="explicit_read")
        return prediction
    if entities == supplied:
        return prediction
    # An explicit venue change can only disambiguate an already detected span.
    # A second event, conjunction or a changed offset still requires clarification.
    if (kind == "UPDATE_EVENT" and [e["label"] for e in entities] == ["EVENT_REFERENCE", "LOCATION"]
            and supplied == [entities[0], dict(entities[1], label="EVENT_REFERENCE")]
            and not _READ_TARGET.search(entities[1]["text"])
            and not re.search(r"\b(?:y|e)\b", text, re.I)):
        return dict(prediction, entities=entities, entity_source=VERSION, rule="literal_venue")
    # Preserve complex roles and every duplicate that might represent a second event.
    old = Counter(e["label"] for e in supplied)
    new = Counter(e["label"] for e in entities)
    if old.get("WEEKDAY") == 1 and not old.get("DATE") and new.get("DATE"):
        old["DATE"] = old.pop("WEEKDAY")
    if not old <= new:
        return prediction
    return dict(prediction, entities=entities, entity_source=VERSION, rule="literal_slots")


def hybrid(primary, *, replies=None):
    directory, model = primary

    def predict(selected, text):
        if selected != directory:
            raise ValueError("Unexpected model path")
        if rejects_request(text):
            return dict(status="experimental_candidate", intent="OUT_OF_SCOPE", entities=[], rule="scope")
        result = model(selected, text)
        if replies is not None and result.get("intent") != "OUT_OF_SCOPE" and result.get("status") == "experimental_candidate":
            from .frame_reply import _CLOCK_REPLY
            clock = _CLOCK_REPLY.fullmatch(text)
            if clock:
                other, infer = replies
                alternate = infer(other, text)
                if alternate.get("intent") == "OUT_OF_SCOPE":
                    return alternate
                expected = literal_entities(text, [EntitySpan(*clock.span("clock"), "TIME")])
                if (alternate.get("status") == "experimental_candidate" and
                        alternate.get("intent") == "PROVIDE_INFORMATION" and
                        alternate.get("entity_source") == "crf" and alternate.get("entities") == expected):
                    return alternate
        return refine(text, result)
    return directory, predict
