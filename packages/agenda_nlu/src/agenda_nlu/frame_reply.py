"""Literal user replies to a scoped temporal clarification.

Pure preparation only. The caller must authenticate the user, serialize updates,
and discard expired or revoked contexts. Neither the model nor this helper grants
access, confirms a proposal, or executes a calendar operation.
"""
from dataclasses import dataclass
from datetime import time
import re

from .scope_policy import rejects_request
from .temporal_context import TemporalContext, inspect_temporal_context, clarify_temporal_context
from .temporal_preparation import LocalEndpoint

_CLOCK_REPLY = re.compile(
    r'\s*(?:la\s+hora(?:\s+de\s+inicio)?\s+es|'
    r'(?:la\s+)?hora\s+de\s+inicio\s*:\s*|'
    r'(?:(?:mejor\s+)?a\s+las|que\s+sea\s+a\s+las))\s*'
    r'(?P<clock>[0-9]{2}:[0-9]{2})'
    r'(?:\s*,\s*(?:porfa|por\s+favor))?\s*[.!]?\s*', re.I)


@dataclass(frozen=True)
class ReplyOutcome:
    status: str
    context: TemporalContext | None = None


def clarify_start_reply(text, context, scope, revision, now, zone, directory, predict):
    """Prepare a literal start-time correction to an existing temporal draft.

    ``predict(directory, text)`` must return PROVIDE_INFORMATION and precisely
    the literal TIME span from its CRF. Ambiguity or disagreement leaves the
    original context untouched. This function never authenticates the supplied
    scope; the backend must do so independently before calling it.
    """
    checked = inspect_temporal_context(context, scope, revision, now, zone)
    if checked.status in ("changed", "expired", "stale", "invalid", "unavailable"):
        return ReplyOutcome(checked.status, checked.context)
    if checked.context is None or checked.context.draft.revision != revision:
        return ReplyOutcome("changed", checked.context)
    draft = checked.context.draft
    if checked.status != "clarification_required" or draft.result.field != "timed_start":
        return ReplyOutcome("invalid")
    if not isinstance(text, str) or not text.strip() or len(text) > 512 or '\n' in text or '\r' in text:
        return ReplyOutcome("clarification_required")
    if rejects_request(text):
        return ReplyOutcome("unsupported")
    match = _CLOCK_REPLY.fullmatch(text)
    if not match:
        return ReplyOutcome("clarification_required")
    try:
        hour, minute = map(int, match['clock'].split(':'))
        local_time = time(hour, minute)
    except ValueError:
        return ReplyOutcome("clarification_required")
    endpoint = draft.source.timed_start
    if not isinstance(endpoint, LocalEndpoint):
        return ReplyOutcome("invalid")
    if not callable(predict):
        return ReplyOutcome("unavailable")
    try:
        answer = predict(directory, text)
    except (ValueError, TypeError, KeyError, RuntimeError, OSError, ImportError):
        return ReplyOutcome("unavailable")
    start, end = match.span('clock')
    expected = [{"label": "TIME", "text": text[start:end], "start": start, "end": end}]
    if (not isinstance(answer, dict) or answer.get("status") != "experimental_candidate" or
            answer.get("intent") != "PROVIDE_INFORMATION" or answer.get("entity_source") != "crf" or
            answer.get("entities") != expected):
        return ReplyOutcome("model_mismatch")
    result = clarify_temporal_context(checked.context, scope, revision, now, zone, "timed_start",
                                      LocalEndpoint(endpoint.day, local_time))
    return ReplyOutcome(result.status, result.context)
