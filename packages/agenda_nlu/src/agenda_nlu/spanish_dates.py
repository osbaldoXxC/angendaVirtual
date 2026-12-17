"""Resolve a limited set of Spanish civil-date expressions without guessing.

This pure helper does not parse complete instructions, infer years, time zones,
appointment times or authorization. Ranges have inclusive civil endpoints;
conversion to a calendar's exclusive end is a separate explicit operation.
"""
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from .relative_dates import relative_offset


@dataclass(frozen=True)
class SpanishDateResult:
    status: str
    start: date | None = None
    end: date | None = None
    question: str | None = None


_MONTHS = {name: index for index, name in enumerate((
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'), 1)}
_ABSOLUTE = re.compile(r'(?:el\s+)?(\d{1,2})\s+de\s+([a-záéíóúñ]+)(?:\s+(?:de(?:l)?\s+)?(\d{4}))?')
_ISO_DATE = re.compile(r'(?:el )?([0-9]{4}-[0-9]{2}-[0-9]{2})')
_WEEKDAYS = {
    'lunes': 0, 'martes': 1, 'miércoles': 2, 'miercoles': 2, 'jueves': 3,
    'viernes': 4, 'sábado': 5, 'sabado': 5, 'domingo': 6,
}
_WEEKDAY = re.compile(
    rf"(?:el |este |próximo |proximo )?({'|'.join(_WEEKDAYS)})(?:\s+(.+))?"
)


def _one(expression: str, today: date) -> SpanishDateResult:
    try:
        offset = relative_offset(expression)
        if offset is not None:
            return SpanishDateResult('resolved', today + timedelta(days=offset))
        weekday = _WEEKDAY.fullmatch(expression)
        if weekday:
            day_name, rest = weekday.groups()
            if not rest or not (_ABSOLUTE.fullmatch(rest) or _ISO_DATE.fullmatch(rest)):
                return SpanishDateResult(
                    'clarification_required', question=f'¿Qué fecha completa corresponde al {day_name}?'
                )
            expression = rest
        iso = _ISO_DATE.fullmatch(expression)
        absolute = _ABSOLUTE.fullmatch(expression)
        if iso:
            try:
                civil = date.fromisoformat(iso[1])
            except ValueError:
                return SpanishDateResult('clarification_required', question='La fecha no es válida. ¿Cuál es la fecha correcta?')
        elif absolute:
            day, month, year = absolute.groups()
            if month not in _MONTHS:
                return SpanishDateResult('clarification_required', question='¿Qué mes corresponde?')
            if year is None:
                return SpanishDateResult('clarification_required', question='¿De qué año es la fecha?')
            try:
                civil = date(int(year), _MONTHS[month], int(day))
            except ValueError:
                return SpanishDateResult('clarification_required', question='La fecha no es válida. ¿Cuál es la fecha correcta?')
        if iso or absolute:
            if weekday and civil.weekday() != _WEEKDAYS[weekday[1]]:
                return SpanishDateResult(
                    'clarification_required', question='El día de la semana no coincide. ¿Cuál es la fecha correcta?'
                )
            return SpanishDateResult('resolved', civil)
    except OverflowError:
        return SpanishDateResult('clarification_required', question='¿Puedes indicar una fecha válida?')
    return SpanishDateResult('clarification_required', question='¿Puedes precisar la fecha completa?')


def normalize_spanish_date(expression: str, reference_instant: datetime, zone: str) -> SpanishDateResult:
    """Resolve a whole date mention or an explicit inclusive `de ... a ...` range.

    Clock and IANA zone are mandatory even for absolute dates. Missing years,
    dates for bare weekdays, shorthand range endpoints and unsupported
    expressions are never filled from the reference. An explicit weekday must
    match its date. The result must be revalidated by its caller.
    """
    if (not isinstance(expression, str) or not expression.strip()
            or not isinstance(reference_instant, datetime) or reference_instant.tzinfo is None
            or not isinstance(zone, str) or not zone or zone != zone.strip()):
        return SpanishDateResult('invalid')
    try:
        if reference_instant.utcoffset() is None:
            return SpanishDateResult('invalid')
        today = reference_instant.astimezone(ZoneInfo(zone)).date()
    except (ValueError, OverflowError, OSError, ZoneInfoNotFoundError):
        return SpanishDateResult('unavailable')
    value = ' '.join(expression.casefold().split())
    if value.startswith('de ') and ' a ' in value:
        parts = value[3:].split(' a ')
        if len(parts) != 2 or not all(parts):
            return SpanishDateResult('clarification_required', question='¿Cuáles son las fechas de inicio y fin?')
        start, end = (_one(part, today) for part in parts)
        if start.status != 'resolved':
            return start
        if end.status != 'resolved':
            return end
        if end.start < start.start:
            return SpanishDateResult('clarification_required', question='¿Cuál es el orden correcto de las fechas?')
        return SpanishDateResult('resolved', start.start, end.start)
    return _one(value, today)
