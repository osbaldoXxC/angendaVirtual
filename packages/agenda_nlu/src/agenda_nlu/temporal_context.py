"""Inactivity-bounded temporal dialogue lifecycle; storage remains unselected.

Pure transformations only. The caller must authenticate and revalidate scope,
classify a genuine user action, serialize updates and discard old copies. These
helpers do not grant access, renew a session, or confirm a calendar mutation.
"""
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
from typing import Literal

from .temporal_dialogue import (
    TemporalDraft, TemporalScope, clarify_temporal_endpoint,
    prepare_temporal_draft, revalidate_temporal_draft,
)
from .temporal_preparation import LocalEndpoint, TemporalInput

_INACTIVITY = timedelta(minutes=30)


@dataclass(frozen=True)
class TemporalContext:
    """The hosting service owns this value and must erase it when invalidated."""
    draft: TemporalDraft
    last_valid_interaction: datetime


@dataclass(frozen=True)
class ContextOutcome:
    status: Literal["ready", "changed", "clarification_required", "expired", "stale", "invalid", "unavailable"]
    context: TemporalContext | None = None


def _utc(value: object) -> datetime | None:
    if not isinstance(value, datetime) or value.tzinfo is None:
        return None
    try:
        if value.utcoffset() is None:
            return None
        return value.astimezone(timezone.utc)
    except (OverflowError, ValueError, OSError):
        return None


def _check(context: object, scope: TemporalScope, revision: int, now: datetime) -> str | None:
    if (not isinstance(context, TemporalContext) or not isinstance(context.draft, TemporalDraft)
            or context.draft.scope != scope or type(revision) is not int or context.draft.revision != revision):
        return "stale"
    clock, previous = _utc(now), _utc(context.last_valid_interaction)
    if clock is None or previous is None or clock < previous:
        return "unavailable"
    if clock - previous >= _INACTIVITY:
        return "expired"
    return None


def begin_temporal_context(scope: TemporalScope, source: TemporalInput, now: datetime) -> ContextOutcome:
    """Start only for an independently authenticated, explicit user input."""
    clock = _utc(now)
    if clock is None or not isinstance(source, TemporalInput):
        return ContextOutcome("invalid")
    result = prepare_temporal_draft(scope, replace(source, reference_instant=clock))
    if result.draft is None:
        return ContextOutcome(result.status)
    return ContextOutcome(result.status, TemporalContext(result.draft, clock))


def inspect_temporal_context(context: TemporalContext, scope: TemporalScope, revision: int,
                             now: datetime, zone: str) -> ContextOutcome:
    """Check expiry and re-resolve; an inspection never renews inactivity."""
    invalid = _check(context, scope, revision, now)
    if invalid:
        return ContextOutcome(invalid)
    clock = _utc(now)
    if clock is None:
        return ContextOutcome("unavailable")
    result = revalidate_temporal_draft(context.draft, scope, revision, clock, zone)
    if result.draft is None:
        return ContextOutcome(result.status)
    return ContextOutcome(result.status, TemporalContext(result.draft, context.last_valid_interaction))


def clarify_temporal_context(context: TemporalContext, scope: TemporalScope, revision: int,
                             now: datetime, zone: str, field: Literal["timed_start", "timed_end"],
                             endpoint: LocalEndpoint) -> ContextOutcome:
    """Accept a user-supplied correction after current scope/time revalidation.

    A changed result or zone must be reviewed first; no pending clarification
    is applied to a different temporal revision. Only a successfully prepared
    explicit correction renews inactivity. The caller must verify that it came
    from the user, not polling, a retry, another session, or a model.
    """
    checked = inspect_temporal_context(context, scope, revision, now, zone)
    if checked.status in ("changed", "expired", "stale", "invalid", "unavailable"):
        return checked
    if checked.context is not None and checked.context.draft.revision != revision:
        return ContextOutcome("changed", checked.context)
    if checked.context is None or checked.status != "clarification_required":
        return ContextOutcome("invalid")
    result = clarify_temporal_endpoint(checked.context.draft, scope, revision, field, endpoint)
    if result.draft is None:
        return ContextOutcome(result.status)
    # Repeating the unresolved time, including a rejected offset for that
    # same time, cannot count as a correction or advance the revision.
    previous = getattr(checked.context.draft.source, field)
    if endpoint == previous or (
        result.draft.result.reason == "invalid_choice"
        and previous is not None
        and replace(endpoint, selected_offset=None) == replace(previous, selected_offset=None)
    ):
        return checked
    if result.draft.result.reason in ("invalid_choice", "nonexistent"):
        return ContextOutcome(result.status, TemporalContext(result.draft, context.last_valid_interaction))
    clock = _utc(now)
    if clock is None:
        return ContextOutcome("unavailable")
    return ContextOutcome(result.status, TemporalContext(result.draft, clock))
