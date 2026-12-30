"""Normalize explicitly extracted Spanish time mentions without creating events.

These parsers recognize a bounded grammar, never infer a date, timezone,
AM/PM, reminder direction, or an authorization. Unrecognized text is invalid.
"""
from dataclasses import dataclass
from datetime import time, timedelta
import re
import unicodedata
from typing import Literal


@dataclass(frozen=True)
class TimeMention:
    status: Literal["resolved", "ambiguous", "invalid"]
    value: time | None = None
    candidates: tuple[time, ...] = ()


@dataclass(frozen=True)
class DurationMention:
    status: Literal["resolved", "invalid"]
    value: timedelta | None = None


HOUR_12_PATTERN = r"(?:una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|[1-9]|1[0-2])"

_UNITS = {
    "cero": 0, "un": 1, "uno": 1, "una": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5,
    "seis": 6, "siete": 7, "ocho": 8, "nueve": 9, "diez": 10, "once": 11, "doce": 12,
    "trece": 13, "catorce": 14, "quince": 15, "dieciseis": 16, "diecisiete": 17,
    "dieciocho": 18, "diecinueve": 19, "veinte": 20, "veintiuno": 21, "veintiun": 21,
    "veintiuna": 21, "veintidos": 22, "veintitres": 23, "veinticuatro": 24,
    "veinticinco": 25, "veintiseis": 26, "veintisiete": 27, "veintiocho": 28, "veintinueve": 29,
    "treinta": 30, "cuarenta": 40, "cincuenta": 50,
}


def _normalize(value: object) -> str | None:
    if not isinstance(value, str) or not value.strip() or len(value) > 200:
        return None
    value = unicodedata.normalize("NFD", value.casefold())
    return " ".join("".join(char for char in value if unicodedata.category(char) != "Mn").split())


def _number(value: str) -> int | None:
    if re.fullmatch(r"[0-9]{1,3}", value):
        return int(value)
    if value in _UNITS:
        return _UNITS[value]
    match = re.fullmatch(r"(treinta|cuarenta|cincuenta) y (un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)", value)
    return _UNITS[match[1]] + _UNITS[match[2]] if match else None


def normalize_time(value: object, *, clock_format: Literal["auto", "24h"] = "auto") -> TimeMention:
    """Return local wall-clock candidates; ambiguous inputs require clarification.

    Unqualified 1–12 are ambiguous unless the caller explicitly selects 24h
    notation. "Noche" is ambiguous except for twelve; no regional night-hour
    boundary is inferred. Leading-zero numeric hours express 24h notation.
    """
    text = _normalize(value)
    if text is None or clock_format not in ("auto", "24h"):
        return TimeMention("invalid")
    if text in ("mediodia", "el mediodia", "al mediodia"):
        return TimeMention("resolved", time(12), (time(12),))
    if text in ("medianoche", "la medianoche", "la media noche", "a medianoche", "a la medianoche"):
        return TimeMention("resolved", time(0), (time(0),))
    text = re.sub(r"^(?:a las |a la |las |la )", "", text)
    suffix = re.search(r"\s+(a\.?\s*m\.?|p\.?\s*m\.?|de la manana|de la tarde|de la noche|por la manana|por la tarde|por la noche)$", text)
    period = suffix.group(1).replace(".", "").replace(" ", "") if suffix else None
    if suffix:
        text = text[:suffix.start()]
    on_the_hour = re.fullmatch(rf"({HOUR_12_PATTERN}) en punto", text)
    if on_the_hour:
        if period not in ("delamanana", "delatarde", "delanoche"):
            return TimeMention("invalid")
        text = on_the_hour[1]
    pieces = text.split(":")
    if len(pieces) == 2 and re.fullmatch(r"[0-9]{1,2}", pieces[0]) and re.fullmatch(r"[0-9]{2}", pieces[1]):
        hour, minute = int(pieces[0]), int(pieces[1])
        leading_zero = len(pieces[0]) == 2 and pieces[0][0] == "0"
    elif len(pieces) == 1:
        leading_zero = bool(re.fullmatch(r"0[0-9]", text))
        modifier = re.fullmatch(r"(.+?) y (cuarto|media|[a-z ]+|[0-9]{1,2})", text)
        hour_text = modifier[1] if modifier else text
        if re.fullmatch(r"[0-9]{3}", hour_text):
            return TimeMention("invalid")
        hour = _number(hour_text)
        if modifier:
            minute = {"cuarto": 15, "media": 30}.get(modifier[2])
            if minute is None:
                minute = _number(modifier[2])
        else:
            minute = 0
    else:
        return TimeMention("invalid")
    if hour is None or minute is None or not 0 <= hour <= 23 or not 0 <= minute <= 59:
        return TimeMention("invalid")
    if period:
        if not 1 <= hour <= 12:
            return TimeMention("invalid")
        if period in ("am", "delamanana", "porlamanana"):
            if hour == 12 and period != "am":
                return TimeMention("ambiguous", candidates=(time(0, minute), time(12, minute)))
            hours = (hour % 12,)
        elif period in ("pm", "delatarde", "porlatarde"):
            hours = (hour % 12 + 12,)
        elif hour == 12:
            hours = (0,)
        else:
            hours = (hour, hour + 12)
    elif clock_format == "24h" or leading_zero or hour == 0 or hour > 12:
        hours = (hour,)
    else:
        hours = (hour % 12, hour % 12 + 12)
    candidates = tuple(time(item, minute) for item in sorted(hours))
    return TimeMention("resolved", candidates[0], candidates) if len(candidates) == 1 else TimeMention("ambiguous", candidates=candidates)


def normalize_duration(value: object) -> DurationMention:
    """Parse an explicit positive duration from 1 minute through 365 days.

    Accepted units are minutes, hours and days; combinations use "y". Both
    durations and reminder offsets are unsigned; direction is a separate input.
    """
    text = _normalize(value)
    if text is None:
        return DurationMention("invalid")
    text = re.sub(r"^(?:durante |por )", "", text)
    if text in ("media hora", "una media hora"):
        minutes = 30
    elif text in ("un cuarto de hora", "cuarto de hora"):
        minutes = 15
    else:
        if re.search(r"\s+y\s+(?:media|cuarto)$", text) and not re.search(r"horas?\s+y\s+(?:media|cuarto)$", text):
            return DurationMention("invalid")
        text = re.sub(r"\s+y\s+media$", " y 30 minutos", text)
        text = re.sub(r"\s+y\s+cuarto$", " y 15 minutos", text)
        pattern = re.compile(r"(.+?)\s+(minutos?|horas?|dias?)(?:\s+y\s+|$)")
        pos, minutes, seen = 0, 0, set()
        while pos < len(text):
            match = pattern.match(text, pos)
            if not match:
                return DurationMention("invalid")
            number = _number(match[1])
            unit = match[2].rstrip("s")
            if number is None or unit in seen:
                return DurationMention("invalid")
            seen.add(unit)
            minutes += number * {"minuto": 1, "hora": 60, "dia": 1440}[unit]
            pos = match.end()
    if not 1 <= minutes <= 365 * 24 * 60:
        return DurationMention("invalid")
    return DurationMention("resolved", timedelta(minutes=minutes))


def normalize_reminder_offset(value: object) -> DurationMention:
    """Normalize an explicit offset magnitude; do not infer before/after."""
    return normalize_duration(value)
