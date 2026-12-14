"""Local, host-owned temporal clarification; never an authorization or a write.

The host authenticates the current actor, session, owner and binding on every
call, serializes updates and discards contexts on logout, revocation or cancel.
Start accepts only a current explicit structured input, never conversation
history. The supplied predictor is the host's integral_turn.strategy pair.
"""
from dataclasses import dataclass
from datetime import time
import re
from uuid import UUID

from .frame_reply import clarify_start_reply
from .scope_policy import rejects_request
from .temporal_context import begin_temporal_context, clarify_temporal_context, inspect_temporal_context
from .temporal_preparation import LocalEndpoint


@dataclass(frozen=True)
class ScopedContext:
    binding_id: str
    temporal: object


@dataclass(frozen=True)
class TurnOutcome:
    status: str
    context: ScopedContext | None = None


_END_REPLY = re.compile(
    r'\s*(?:la\s+hora\s+(?:de\s+fin|final)\s+es|'
    r'(?:la\s+)?hora\s+(?:de\s+fin|final)\s*:)\s*'
    r'(?P<clock>[0-9]{2}:[0-9]{2})(?:\s*,\s*(?:porfa|por\s+favor))?\s*[.!]?\s*', re.I)
_UNTIL_REPLY = re.compile(r'\s*hasta\s+las\s+(?P<clock>[0-9]{2}:[0-9]{2})\s*[.!]?\s*', re.I)


def contextual_strategy(models):
    """Wrap the host's loaded integral strategy with a guarded end reply.

    Both models are evaluated for this one literal form. A refusal or failed
    primary prediction cannot be overridden by the secondary model.
    """
    from .integral_turn import strategy

    directory, primary = strategy(models, literal=True)
    secondary_directory, secondary = models['secondary']

    def predict(selected, text):
        result = primary(selected, text)
        match = _UNTIL_REPLY.fullmatch(text) if isinstance(text, str) else None
        if (match is None or not isinstance(result, dict) or result.get('status') != 'experimental_candidate'
                or result.get('intent') == 'OUT_OF_SCOPE'):
            return result
        alternate = secondary(secondary_directory, text)
        if isinstance(alternate, dict) and alternate.get('intent') == 'OUT_OF_SCOPE':
            return alternate
        start, end = match.span('clock')
        expected = [{'label': 'END_TIME', 'text': text[start:end], 'start': start, 'end': end}]
        if (isinstance(alternate, dict) and alternate.get('status') == 'experimental_candidate'
                and alternate.get('intent') == 'PROVIDE_INFORMATION' and alternate.get('entity_source') == 'crf'
                and alternate.get('entities') == expected):
            return alternate
        return result

    return directory, predict


def _binding(value):
    try:
        return isinstance(value, str) and str(UUID(value)) == value
    except (ValueError, TypeError, AttributeError):
        return False


def begin_turn(scope, binding_id, source, now):
    """Begin from explicit structured user input, supplied by the host."""
    if not _binding(binding_id):
        return TurnOutcome('invalid')
    result = begin_temporal_context(scope, source, now)
    return TurnOutcome(result.status, ScopedContext(binding_id, result.context) if result.context else None)


def reply_turn(text, context, scope, binding_id, revision, now, zone, directory, predict):
    """Apply a single literal user reply after the host revalidates access.

    Never reconstruct a context from prior messages or infer identity. Rejected
    replies do not renew inactivity; discard terminal invalidation results.
    """
    if not _binding(binding_id) or not isinstance(context, ScopedContext) or context.binding_id != binding_id:
        return TurnOutcome('stale')
    checked = inspect_temporal_context(context.temporal, scope, revision, now, zone)
    if checked.status in ('changed', 'expired', 'stale', 'invalid', 'unavailable'):
        return TurnOutcome(checked.status, ScopedContext(binding_id, checked.context) if checked.context else None)
    if checked.context is None or checked.context.draft.revision != revision:
        return TurnOutcome('changed', ScopedContext(binding_id, checked.context) if checked.context else None)
    if checked.status != 'clarification_required':
        return TurnOutcome('invalid')
    if not isinstance(text, str) or not text.strip() or len(text) > 512 or '\n' in text or '\r' in text:
        return TurnOutcome('clarification_required')
    if rejects_request(text):
        return TurnOutcome('unsupported')
    field = checked.context.draft.result.field
    if field == 'timed_start':
        result = clarify_start_reply(text, checked.context, scope, revision, now, zone, directory, predict)
    elif field == 'timed_end':
        until = _UNTIL_REPLY.fullmatch(text)
        match = until or _END_REPLY.fullmatch(text)
        if not match:
            return TurnOutcome('clarification_required')
        try:
            local_time = time(*map(int, match['clock'].split(':')))
        except ValueError:
            return TurnOutcome('clarification_required')
        endpoint = checked.context.draft.source.timed_end
        if not isinstance(endpoint, LocalEndpoint):
            return TurnOutcome('invalid')
        if not callable(predict):
            return TurnOutcome('unavailable')
        try:
            answer = predict(directory, text)
        except (ValueError, TypeError, KeyError, RuntimeError, OSError, ImportError):
            return TurnOutcome('unavailable')
        start, end = match.span('clock')
        expected = [{'label': 'END_TIME' if until else 'TIME', 'text': text[start:end], 'start': start, 'end': end}]
        if (not isinstance(answer, dict) or answer.get('status') != 'experimental_candidate'
                or answer.get('intent') != 'PROVIDE_INFORMATION' or answer.get('entity_source') != 'crf'
                or answer.get('entities') != expected):
            return TurnOutcome('model_mismatch')
        result = clarify_temporal_context(checked.context, scope, revision, now, zone, field,
                                          LocalEndpoint(endpoint.day, local_time))
    else:
        return TurnOutcome('invalid')
    return TurnOutcome(result.status, ScopedContext(binding_id, result.context) if result.context else None)
