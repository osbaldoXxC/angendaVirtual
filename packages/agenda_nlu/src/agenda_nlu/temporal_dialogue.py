"""Scoped temporal draft preparation for a future authorized dialogue.

Pure in-memory transformations only: this module does not interpret utterances,
look up calendars, persist context, confirm a proposal or authorize a write.
Callers must independently authenticate scope, manage expiry and discard drafts
on logout, revocation, context changes or cancellation.
"""
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .temporal_preparation import LocalEndpoint, TemporalInput, TemporalPreparation, prepare_temporal_fields
from .temporal_resolution import resolve_relative_civil_day


@dataclass(frozen=True)
class TemporalScope:
    actor_id: str
    owner_id: str
    session_id: str
    dialogue_id: str


@dataclass(frozen=True)
class TemporalDraft:
    scope: TemporalScope
    revision: int
    source: TemporalInput
    result: TemporalPreparation


@dataclass(frozen=True)
class TemporalDraftOutcome:
    status: Literal["ready", "clarification_required", "invalid", "unavailable", "stale", "changed"]
    draft: TemporalDraft | None = None


def _valid_scope(scope: object) -> bool:
    if not isinstance(scope, TemporalScope):
        return False
    try:
        return all(isinstance(value, str) and str(UUID(value)) == value for value in (
            scope.actor_id, scope.owner_id, scope.session_id, scope.dialogue_id
        ))
    except (ValueError, TypeError, AttributeError):
        return False


def _known_zone(zone: object) -> bool:
    if not isinstance(zone, str) or not zone or zone != zone.strip():
        return False
    try:
        ZoneInfo(zone)
        return True
    except (ValueError, ZoneInfoNotFoundError, OSError):
        return False


def prepare_temporal_draft(scope: TemporalScope, source: TemporalInput) -> TemporalDraftOutcome:
    """Prepare explicit temporal fields without creating or confirming a proposal."""
    if not _valid_scope(scope) or not isinstance(source, TemporalInput):
        return TemporalDraftOutcome("invalid")
    if not _known_zone(source.zone):
        return TemporalDraftOutcome("unavailable")
    result = prepare_temporal_fields(source)
    if result.status in ("invalid", "unavailable"):
        return TemporalDraftOutcome(result.status)
    return TemporalDraftOutcome(result.status, TemporalDraft(scope, 1, source, result))


def clarify_temporal_endpoint(draft: TemporalDraft, scope: TemporalScope, revision: int,
                              field: Literal["timed_start", "timed_end"],
                              endpoint: LocalEndpoint) -> TemporalDraftOutcome:
    """Replace only the endpoint that explicitly requires clarification.

    The caller supplies the user's correction/offset; unaffected fields remain
    unchanged. Scope and revision are guards, not proof of authorization.
    """
    if (not isinstance(draft, TemporalDraft) or not _valid_scope(scope)
            or draft.scope != scope or type(revision) is not int or revision != draft.revision):
        return TemporalDraftOutcome("stale")
    if (draft.result.status != "clarification_required" or field != draft.result.field
            or field not in ("timed_start", "timed_end") or not isinstance(endpoint, LocalEndpoint)):
        return TemporalDraftOutcome("invalid")
    source = replace(draft.source, **{field: endpoint})
    if not _known_zone(source.zone):
        return TemporalDraftOutcome("unavailable")
    result = prepare_temporal_fields(source)
    if result.status in ("invalid", "unavailable"):
        return TemporalDraftOutcome(result.status)
    return TemporalDraftOutcome(result.status, TemporalDraft(scope, revision + 1, source, result))


def _retain_offset_choice(endpoint: LocalEndpoint | None, previous: TemporalInput,
                          current: TemporalInput) -> LocalEndpoint | None:
    """An explicit offset selects an instant for one civil date and zone."""
    if endpoint is None or endpoint.selected_offset is None:
        return endpoint
    if previous.zone != current.zone:
        return replace(endpoint, selected_offset=None)
    relation = endpoint.day.relative
    if relation is None:
        return endpoint
    before_day = resolve_relative_civil_day(previous.reference_instant, previous.zone, relation)
    after_day = resolve_relative_civil_day(current.reference_instant, current.zone, relation)
    if before_day is None or before_day != after_day:
        return replace(endpoint, selected_offset=None)
    return endpoint


def revalidate_temporal_draft(draft: TemporalDraft, scope: TemporalScope, revision: int,
                              reference_instant: datetime, zone: str) -> TemporalDraftOutcome:
    """Re-resolve with the current clock and zone before separate confirmation.

    A changed zone or result requires a new review; an ambiguous time requires
    clarification. A ready result does not authenticate or permit mutation.
    """
    if (not isinstance(draft, TemporalDraft) or not _valid_scope(scope)
            or draft.scope != scope or type(revision) is not int or revision != draft.revision):
        return TemporalDraftOutcome("stale")
    if not _known_zone(zone):
        return TemporalDraftOutcome("unavailable")
    source = replace(draft.source, reference_instant=reference_instant, zone=zone)
    if source.kind == "TIMED":
        source = replace(
            source,
            timed_start=_retain_offset_choice(source.timed_start, draft.source, source),
            timed_end=_retain_offset_choice(source.timed_end, draft.source, source),
        )
    result = prepare_temporal_fields(source)
    if result.status in ("invalid", "unavailable"):
        return TemporalDraftOutcome(result.status)
    changed = zone != draft.source.zone or result != draft.result
    updated = TemporalDraft(scope, revision + 1 if changed else revision, source, result)
    if result.status == "clarification_required":
        return TemporalDraftOutcome("clarification_required", updated)
    return TemporalDraftOutcome("changed" if changed else "ready", updated)
