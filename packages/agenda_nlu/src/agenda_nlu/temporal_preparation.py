"""Structured temporal preparation for a future NLU dialogue.

The caller supplies explicit, already-extracted fields. No command parsing,
model execution, account lookup, persistence, proposal or authorization takes
place here. The result must be resolved again using current timezone data and
revalidated with the backend before any calendar operation.
"""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Literal

from .temporal_resolution import LocalTimeCandidate, resolve_explicit_local_time, resolve_relative_civil_day


@dataclass(frozen=True)
class CivilDay:
    """Specify exactly one absolute date or relative relation."""

    absolute: date | None = None
    relative: Literal["yesterday", "today", "tomorrow"] | None = None


@dataclass(frozen=True)
class LocalEndpoint:
    day: CivilDay
    local_time: time
    # Selection must come explicitly from a user response, never from context
    # inferred by this module. Recheck it against current timezone rules.
    selected_offset: timedelta | None = None


@dataclass(frozen=True)
class TemporalInput:
    """The event type is explicit; no date is converted into an instant."""

    kind: Literal["DATE_ONLY", "ALL_DAY", "TIMED"]
    zone: str
    reference_instant: datetime
    civil_start: CivilDay | None = None
    civil_end: CivilDay | None = None  # exclusive, required for ALL_DAY
    timed_start: LocalEndpoint | None = None
    timed_end: LocalEndpoint | None = None  # absent means explicitly no end


@dataclass(frozen=True)
class TemporalPreparation:
    status: Literal["ready", "clarification_required", "invalid", "unavailable"]
    kind: Literal["DATE_ONLY", "ALL_DAY", "TIMED"] | None = None
    civil_start: date | None = None
    civil_end: date | None = None
    starts_at_utc: datetime | None = None
    ends_at_utc: datetime | None = None
    # Clarification always names the exact field and never creates an event.
    field: Literal["civil_start", "civil_end", "timed_start", "timed_end"] | None = None
    reason: str | None = None
    candidates: tuple[LocalTimeCandidate, ...] = ()


def _civil_day(value: object, zone: str, reference: datetime) -> date | None:
    if not isinstance(value, CivilDay):
        return None
    absolute, relative = value.absolute, value.relative
    if (absolute is None) == (relative is None):
        return None
    if absolute is not None:
        return absolute if isinstance(absolute, date) and not isinstance(absolute, datetime) else None
    if relative not in ("yesterday", "today", "tomorrow"):
        return None
    return resolve_relative_civil_day(reference, zone, relative)


def _endpoint(value: object, zone: str, reference: datetime, field: Literal["timed_start", "timed_end"]) -> TemporalPreparation:
    if not isinstance(value, LocalEndpoint):
        return TemporalPreparation("invalid", field=field, reason="invalid_endpoint")
    day = _civil_day(value.day, zone, reference)
    if day is None:
        return TemporalPreparation("invalid", field=field, reason="invalid_date")
    result = resolve_explicit_local_time(day, value.local_time, zone, selected_offset=value.selected_offset)
    if result.status in ("ambiguous", "nonexistent", "invalid_choice"):
        return TemporalPreparation("clarification_required", field=field, reason=result.status, candidates=result.candidates)
    if result.status == "zone_unavailable":
        return TemporalPreparation("unavailable", field=field, reason=result.status)
    if result.status != "resolved" or result.instant_utc is None:
        return TemporalPreparation("invalid", field=field, reason=result.status)
    return TemporalPreparation("ready", starts_at_utc=result.instant_utc)


def prepare_temporal_fields(value: object) -> TemporalPreparation:
    """Resolve explicit temporal fields for a draft; never commit or approve.

    All-day bounds are civil and the end is exclusive. A timed end, if
    supplied, must be strictly later than its start after explicit timezone
    resolution; missing ends are never inferred. Invalid or ambiguous inputs
    are returned without a partial executable result.
    """
    if not isinstance(value, TemporalInput) or value.kind not in ("DATE_ONLY", "ALL_DAY", "TIMED"):
        return TemporalPreparation("invalid", reason="invalid_input")
    if not isinstance(value.zone, str) or not value.zone or value.zone != value.zone.strip():
        return TemporalPreparation("invalid", reason="invalid_zone")
    if not isinstance(value.reference_instant, datetime) or value.reference_instant.tzinfo is None:
        return TemporalPreparation("invalid", reason="invalid_clock")
    try:
        if value.reference_instant.utcoffset() is None:
            return TemporalPreparation("invalid", reason="invalid_clock")
    except (ValueError, OverflowError):
        return TemporalPreparation("invalid", reason="invalid_clock")

    if value.kind in ("DATE_ONLY", "ALL_DAY"):
        if value.timed_start is not None or value.timed_end is not None:
            return TemporalPreparation("invalid", reason="mixed_temporal_types")
        start = _civil_day(value.civil_start, value.zone, value.reference_instant)
        if start is None:
            return TemporalPreparation("invalid", field="civil_start", reason="invalid_date")
        if value.kind == "DATE_ONLY":
            if value.civil_end is not None:
                return TemporalPreparation("invalid", field="civil_end", reason="unexpected_end")
            return TemporalPreparation("ready", kind="DATE_ONLY", civil_start=start)
        end = _civil_day(value.civil_end, value.zone, value.reference_instant)
        if end is None:
            return TemporalPreparation("invalid", field="civil_end", reason="invalid_date")
        if end <= start:
            return TemporalPreparation("invalid", field="civil_end", reason="end_not_after_start")
        return TemporalPreparation("ready", kind="ALL_DAY", civil_start=start, civil_end=end)

    if value.civil_start is not None or value.civil_end is not None:
        return TemporalPreparation("invalid", reason="mixed_temporal_types")
    start = _endpoint(value.timed_start, value.zone, value.reference_instant, "timed_start")
    if start.status != "ready":
        return start
    if value.timed_end is None:
        return TemporalPreparation("ready", kind="TIMED", starts_at_utc=start.starts_at_utc)
    end = _endpoint(value.timed_end, value.zone, value.reference_instant, "timed_end")
    if end.status != "ready":
        return end
    if start.starts_at_utc is None or end.starts_at_utc is None or end.starts_at_utc <= start.starts_at_utc:
        return TemporalPreparation("invalid", field="timed_end", reason="end_not_after_start")
    return TemporalPreparation("ready", kind="TIMED", starts_at_utc=start.starts_at_utc, ends_at_utc=end.starts_at_utc)
