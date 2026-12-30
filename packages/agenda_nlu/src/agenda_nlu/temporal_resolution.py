"""Deterministic temporal primitives for a future authorized dialogue service.

This module does not interpret speech/text, infer missing fields, persist
context, run a model, create proposals or authorize any calendar operation.
The caller must supply an independently validated IANA timezone and clock.
"""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


@dataclass(frozen=True)
class LocalTimeCandidate:
    instant_utc: datetime
    utc_offset: timedelta


@dataclass(frozen=True)
class LocalTimeResolution:
    status: Literal["resolved", "ambiguous", "nonexistent", "invalid", "zone_unavailable", "invalid_choice"]
    instant_utc: datetime | None = None
    candidates: tuple[LocalTimeCandidate, ...] = ()


def _zone(zone_key: object) -> ZoneInfo | None:
    if not isinstance(zone_key, str) or not zone_key or zone_key != zone_key.strip():
        return None
    try:
        return ZoneInfo(zone_key)
    except (ValueError, ZoneInfoNotFoundError, OSError):
        return None


def resolve_relative_civil_day(reference_instant: datetime, zone_key: str, relation: Literal["yesterday", "today", "tomorrow"]) -> date | None:
    """Resolve an explicit relation using the supplied instant and IANA zone.

    Return None for missing clock/zone, an unknown relation, or arithmetic
    overflow. This returns a civil date, never an invented appointment time.
    """
    if not isinstance(reference_instant, datetime) or reference_instant.tzinfo is None or not isinstance(relation, str):
        return None
    try:
        if reference_instant.utcoffset() is None:
            return None
        zone = _zone(zone_key)
        days = {"yesterday": -1, "today": 0, "tomorrow": 1}.get(relation)
        if zone is None or days is None:
            return None
        return reference_instant.astimezone(zone).date() + timedelta(days=days)
    except (OverflowError, ValueError, OSError):
        return None


def resolve_explicit_local_time(day: date, local_time: time, zone_key: str, *, selected_offset: timedelta | None = None) -> LocalTimeResolution:
    """Find valid instants for an explicit local date and 24-hour time.

    An ambiguous local time returns all valid candidates unless a caller has
    supplied a matching offset explicitly. A nonexistent time is rejected;
    it is never shifted. No AM/PM inference, default timezone or policy choice
    is made here. The caller must revalidate this result and authorization at
    commit, including whether timezone rules changed.
    """
    if (not isinstance(day, date) or isinstance(day, datetime) or not isinstance(local_time, time)
            or local_time.tzinfo is not None or (selected_offset is not None and not isinstance(selected_offset, timedelta))):
        return LocalTimeResolution("invalid")
    zone = _zone(zone_key)
    if zone is None:
        return LocalTimeResolution("zone_unavailable")
    try:
        local = datetime.combine(day, local_time)
        candidates: dict[datetime, LocalTimeCandidate] = {}
        for fold in (0, 1):
            zoned = local.replace(tzinfo=zone, fold=fold)
            instant = zoned.astimezone(timezone.utc)
            roundtrip = instant.astimezone(zone)
            if roundtrip.replace(tzinfo=None) == local and roundtrip.utcoffset() is not None:
                candidates[instant] = LocalTimeCandidate(instant, roundtrip.utcoffset())
        values = tuple(candidates[key] for key in sorted(candidates))
    except (OverflowError, ValueError, OSError):
        return LocalTimeResolution("invalid")
    if not values:
        return LocalTimeResolution("nonexistent")
    if selected_offset is not None:
        matching = tuple(candidate for candidate in values if candidate.utc_offset == selected_offset)
        if len(matching) != 1:
            return LocalTimeResolution("invalid_choice", candidates=values)
        return LocalTimeResolution("resolved", instant_utc=matching[0].instant_utc, candidates=values)
    if len(values) != 1:
        return LocalTimeResolution("ambiguous", candidates=values)
    return LocalTimeResolution("resolved", instant_utc=values[0].instant_utc, candidates=values)
