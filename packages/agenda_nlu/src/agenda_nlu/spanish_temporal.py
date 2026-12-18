"""Combine already extracted Spanish mentions into a temporal draft, never an action."""
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from typing import Literal

from .spanish_dates import normalize_spanish_date
from .spanish_times import normalize_duration, normalize_time
from .temporal_preparation import CivilDay, LocalEndpoint, TemporalInput, TemporalPreparation, prepare_temporal_fields


@dataclass(frozen=True)
class TemporalAnswer:
    question: str | None
    result: TemporalPreparation | None = None


def _offset_label(offset: timedelta) -> str:
    seconds = int(offset.total_seconds())
    hours, remainder = divmod(abs(seconds), 3600)
    minutes, seconds_part = divmod(remainder, 60)
    suffix = f":{seconds_part:02d}" if seconds_part else ""
    sign = "-" if seconds < 0 else "+"
    return f"UTC{sign}{hours:02d}:{minutes:02d}{suffix}"


def resolve_mentions(kind: Literal["TIMED", "DATE_ONLY", "ALL_DAY"], *, day: str, zone: str,
                     reference: datetime, start: str | None = None, end: str | None = None,
                     end_day: str | None = None, duration: str | None = None,
                     end_inclusive: bool | None = None, start_offset: timedelta | None = None,
                     end_offset: timedelta | None = None) -> TemporalAnswer:
    """A separate end day for all-day events needs an explicit inclusive/exclusive convention."""
    dates = normalize_spanish_date(day, reference, zone)
    if dates.status != "resolved":
        return TemporalAnswer(dates.question or "¿Puedes confirmar la fecha y la zona horaria?")
    if dates.end is not None and end_day is not None:
        return TemporalAnswer("¿Cuál de las dos fechas finales corresponde?")
    last = dates.end
    if end_day is not None:
        other = normalize_spanish_date(end_day, reference, zone)
        if other.status != "resolved" or other.end is not None:
            return TemporalAnswer(other.question or "¿Qué día termina la cita?")
        last = other.start
    if kind in {"DATE_ONLY", "ALL_DAY"}:
        if any(v is not None for v in (start, end, duration, start_offset, end_offset)):
            return TemporalAnswer("¿La cita lleva horario o solo fechas?")
        if kind == "DATE_ONLY" and (last is not None or end_inclusive is not None):
            return TemporalAnswer("¿Quieres un evento de todo el día con varias fechas?")
        if kind == "ALL_DAY":
            if last is None:
                if end_inclusive is not None:
                    return TemporalAnswer("¿Cuál es el último día del evento?")
                # A05-T represents one explicitly requested whole day as [day, day+1).
                last = dates.start
                end_inclusive = True
            if dates.end is not None and end_inclusive is False:
                return TemporalAnswer("¿Se incluye el último día del intervalo?")
            if dates.end is None and type(end_inclusive) is not bool:
                return TemporalAnswer("¿Se incluye la fecha final?")
            if dates.end is not None or end_inclusive:
                try:
                    last += timedelta(days=1)
                except OverflowError:
                    return TemporalAnswer("¿Puedes indicar una fecha final válida?")
        source = TemporalInput(kind, zone, reference, CivilDay(dates.start), CivilDay(last) if last else None)
    elif kind == "TIMED":
        if end_inclusive is not None or (last is not None or end_offset is not None) and end is None:
            return TemporalAnswer("¿A qué hora y en qué fecha termina la cita?")
        begin = normalize_time(start)
        finish = normalize_time(end) if end is not None else None
        for label, mention in (("inicio", begin), ("fin", finish)):
            if mention is None:
                continue
            if mention.status == "ambiguous":
                choices = " o ".join(t.strftime("%H:%M") for t in mention.candidates)
                return TemporalAnswer(f"¿La hora de {label} es {choices}?")
            if mention.status != "resolved":
                return TemporalAnswer(f"¿Cuál es la hora de {label}?")
        source = TemporalInput(kind, zone, reference,
                               timed_start=LocalEndpoint(CivilDay(dates.start), begin.value, start_offset),
                               timed_end=LocalEndpoint(CivilDay(last or dates.start), finish.value, end_offset)
                               if finish else None)
    else:
        return TemporalAnswer("¿La cita tiene horario, solo fecha o dura todo el día?")
    result = prepare_temporal_fields(source)
    if result.status != "ready":
        label = "fin" if result.field == "timed_end" else "inicio"
        if result.reason in {"ambiguous", "invalid_choice"} and result.candidates:
            choices = " o ".join(_offset_label(item.utc_offset) for item in result.candidates)
            return TemporalAnswer(f"Para la hora de {label} en {zone}, ¿confirmas {choices}?", result)
        messages = {"nonexistent": f"La hora de {label} no existe en esa zona. ¿Qué otra hora prefieres?",
                    "end_not_after_start": "El fin debe ser posterior al inicio. ¿Puedes aclarar el intervalo?"}
        return TemporalAnswer(messages.get(result.reason, "¿Puedes confirmar la fecha, la hora y la zona?"), result)
    if duration is not None:
        length = normalize_duration(duration)
        if length.status != "resolved" or not length.value:
            return TemporalAnswer("¿Cuánto tiempo dura la cita?")
        try:
            calculated = result.starts_at_utc + length.value
        except OverflowError:
            return TemporalAnswer("¿Puedes revisar la duración?")
        if result.ends_at_utc is not None and calculated != result.ends_at_utc:
            return TemporalAnswer("La duración y la hora final no coinciden. ¿Cuál debo usar?")
        result = replace(result, ends_at_utc=calculated)
    return TemporalAnswer(None, result)
