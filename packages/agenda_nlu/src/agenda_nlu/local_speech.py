"""In-memory TTS control for an independently authorized local engine.

No engine is selected or installed here. The host authenticates scope, builds
correctly classified authorized content, and must signal revocation promptly.
No playback, audio persistence, network transfer or domain mutation is supplied.
"""
from dataclasses import dataclass
from threading import RLock
from typing import Callable, Mapping, Protocol

from .temporal_dialogue import TemporalScope, _valid_scope

RATES = (0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0)
PRIVATE_TYPES = frozenset(('name', 'case', 'address', 'time', 'reason'))


class LocalSpeechEngine(Protocol):
    """Injected engine must be local and independently audited by the host."""
    def set_rate(self, rate: float) -> bool: ...
    def play(self, text: str) -> None: ...
    def pause(self) -> None: ...
    def resume(self) -> None: ...
    def stop(self) -> None: ...


@dataclass(frozen=True)
class SpeechPart:
    text: str
    category: str  # public, name, case, address, time, reason, secret


@dataclass(frozen=True)
class SpeechOutcome:
    status: str
    text: str = ''  # filtered text for safe textual fallback only


class LocalSpeechController:
    """Control one scope at a time without storing spoken text or audio.

    The injected access check and classification are not proof of authority.
    All preferences are explicit; secrets are never passed to the engine.
    """
    def __init__(self, engine: LocalSpeechEngine, authorize: Callable[[TemporalScope], bool]):
        if not callable(authorize) or any(not callable(getattr(engine, name, None)) for name in ('set_rate','play','pause','resume','stop')):
            raise ValueError('A local engine and scope verifier are required')
        self._engine, self._authorize = engine, authorize
        self._scope = None
        self._state = 'idle'
        self._lock = RLock()

    def _allowed(self, scope):
        try:
            return _valid_scope(scope) and self._authorize(scope) is True
        except Exception:
            return False

    def _stop(self) -> bool:
        if self._state == 'stopping':
            return False
        self._state = 'stopping'
        try:
            self._engine.stop()
        except Exception:
            # Keep ownership until the engine acknowledges stop.
            self._state = 'stop_failed'
            return False
        self._scope, self._state = None, 'idle'
        return True

    def _still_allowed(self, scope):
        if self._scope != scope or self._state in ('stopping', 'stop_failed'):
            return False
        if self._allowed(scope):
            return True
        self._stop()
        return False

    def start(self, scope: TemporalScope, parts: tuple[SpeechPart, ...], preferences: Mapping[str, bool], *,
              source: str, rate: float = 1.0) -> SpeechOutcome:
        with self._lock:
            if not self._allowed(scope):
                if self._scope == scope:
                    self._stop()
                return SpeechOutcome('denied')
            if self._scope is not None or self._state != 'idle':
                return SpeechOutcome('busy')
            if (source not in ('voice', 'text') or not isinstance(parts, tuple) or not parts
                    or not isinstance(preferences, Mapping) or set(preferences) != PRIVATE_TYPES
                    or any(type(v) is not bool for v in preferences.values())
                    or type(rate) not in (int, float) or rate not in RATES
                    or any(not isinstance(p, SpeechPart) or not isinstance(p.text, str) or not p.text.strip()
                           or p.category not in PRIVATE_TYPES | {'public', 'secret'} for p in parts)):
                return SpeechOutcome('invalid')
            text = ' '.join(p.text for p in parts if p.category == 'public' or
                            (p.category in PRIVATE_TYPES and preferences[p.category]))
            if not text:
                return SpeechOutcome('text_only')
            if source != 'voice':
                return SpeechOutcome('text_only', text)
            self._scope, self._state = scope, 'starting'
            try:
                ready = self._engine.set_rate(rate) is True
                if not self._still_allowed(scope):
                    return SpeechOutcome('denied')
                if ready:
                    self._engine.play(text)
            except Exception:
                ready = False
            if not self._still_allowed(scope):
                return SpeechOutcome('denied')
            if not ready:
                self._stop()
                return (SpeechOutcome('text_only', text) if self._allowed(scope)
                        else SpeechOutcome('denied'))
            self._state = 'playing'
            return SpeechOutcome('playing')

    def control(self, scope: TemporalScope, action: str, *, rate: float | None = None) -> SpeechOutcome:
        with self._lock:
            if scope != self._scope or self._scope is None:
                return SpeechOutcome('denied')
            if not self._allowed(scope):
                self._stop()
                return SpeechOutcome('denied')
            if action == 'stop':
                return SpeechOutcome('stopped' if self._stop() else 'unavailable')
            if self._state in ('stopping', 'stop_failed'):
                return SpeechOutcome('unavailable')
            if action == 'rate' and (type(rate) not in (int, float) or rate not in RATES):
                return SpeechOutcome('invalid')
            if (action == 'pause' and self._state != 'playing') or (action == 'resume' and self._state != 'paused'):
                return SpeechOutcome('invalid')
            if action not in ('pause', 'resume', 'rate'):
                return SpeechOutcome('invalid')
            try:
                if action == 'rate':
                    ready = self._engine.set_rate(rate) is True
                else:
                    getattr(self._engine, action)()
                    ready = True
            except Exception:
                ready = False
            if not self._still_allowed(scope):
                return SpeechOutcome('denied')
            if not ready:
                self._stop()
                return SpeechOutcome('text_only')
            if action != 'rate':
                self._state = 'paused' if action == 'pause' else 'playing'
            return SpeechOutcome(self._state)

    def revoke(self, scope: TemporalScope) -> None:
        """Host invokes on logout, revocation, scope or privacy change."""
        with self._lock:
            if self._scope == scope:
                self._stop()
