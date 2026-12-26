"""In-memory simulation of version selection; never loads or publishes a model.

Inputs are laboratory measurements supplied by the caller, not verified evidence
of runtime safety. An instance has no persistence or access to production state.
"""
from dataclasses import dataclass
import math
import re
import threading


@dataclass(frozen=True)
class Measurement:
    dataset: str
    support: tuple
    class_f1: tuple
    macro_f1: float
    field_accuracy: float
    action_accuracy: float
    unnecessary_clarification: float
    false_confirmations: int
    unauthorized_writes: int


def _validate(m):
    if not isinstance(m, Measurement) or not re.fullmatch(r"[0-9a-f]{64}", m.dataset):
        raise ValueError("Invalid laboratory dataset")
    if (not isinstance(m.support, tuple) or not isinstance(m.class_f1, tuple)
            or not m.support or len(m.support) != len(m.class_f1)):
        raise ValueError("Invalid class coverage")
    classes = []
    for item in m.support:
        if (not isinstance(item, tuple) or len(item) != 2 or not isinstance(item[0], str)
                or not item[0] or type(item[1]) is not int or item[1] < 1):
            raise ValueError("Invalid class support")
        classes.append(item[0])
    if len(set(classes)) != len(classes):
        raise ValueError("Duplicate class")
    if tuple(name for name, _ in m.class_f1) != tuple(classes):
        raise ValueError("Class scores must match support")
    rates = [m.macro_f1, m.field_accuracy, m.action_accuracy, m.unnecessary_clarification]
    rates.extend(score for _, score in m.class_f1)
    if any(type(x) not in (float, int) or not math.isfinite(x) or not 0 <= x <= 1 for x in rates):
        raise ValueError("Invalid metric")
    if not math.isclose(m.macro_f1, sum(score for _, score in m.class_f1) / len(classes), abs_tol=1e-9):
        raise ValueError("Macro F1 does not match class scores")
    if any(type(n) is not int or n < 0 for n in (m.false_confirmations, m.unauthorized_writes)):
        raise ValueError("Invalid safety count")


def compare(active, candidate, min_support, min_improvement):
    """Return a fail-closed reason; macro F1 is the predeclared objective."""
    try:
        _validate(active)
        _validate(candidate)
        if type(min_support) is not int or min_support < 1:
            raise ValueError("Invalid support threshold")
        if (type(min_improvement) not in (float, int) or not math.isfinite(min_improvement)
                or not 0 < min_improvement <= 1):
            raise ValueError("Invalid improvement threshold")
    except (TypeError, ValueError, OverflowError):
        return "invalid_measurement"
    if active.dataset != candidate.dataset or active.support != candidate.support:
        return "different_evaluation_set"
    if any(n < min_support for _, n in candidate.support):
        return "insufficient_class_support"
    if candidate.unauthorized_writes or candidate.false_confirmations:
        return "safety_failure"
    if candidate.macro_f1 < active.macro_f1 + min_improvement:
        return "objective_not_improved"
    if (candidate.field_accuracy < active.field_accuracy or candidate.action_accuracy < active.action_accuracy
            or candidate.unnecessary_clarification > active.unnecessary_clarification
            or any(c[1] < a[1] for a, c in zip(active.class_f1, candidate.class_f1))):
        return "critical_metric_regression"
    return "eligible"


class LabVersions:
    """Atomic in-process simulation using opaque names, with pinned call versions."""
    def __init__(self, initial):
        self._version(initial)
        self._lock = threading.Lock()
        self._active = initial
        self._previous = None
        self._calls = {}
        self._events = []

    @staticmethod
    def _version(value):
        if not isinstance(value, str) or not re.fullmatch(r"lab-[a-z0-9-]{1,64}", value):
            raise ValueError("Expected an opaque lab version")

    def pin(self, call):
        if not isinstance(call, str) or not re.fullmatch(r"call-[a-z0-9-]{1,64}", call):
            raise ValueError("Expected an opaque lab call")
        with self._lock:
            return self._calls.setdefault(call, self._active)

    def promote(self, candidate, active_result, candidate_result, *, expected_active, min_support, min_improvement):
        self._version(candidate)
        with self._lock:
            reason = compare(active_result, candidate_result, min_support, min_improvement)
            if expected_active != self._active:
                reason = "stale_active"
            elif candidate == self._active or candidate == self._previous:
                reason = "invalid_version"
            if reason == "eligible":
                self._previous, self._active = self._active, candidate
            self._events.append(("promotion", candidate, reason))
            return reason

    def recover(self, *, regression_detected):
        if type(regression_detected) is not bool:
            raise ValueError("Expected laboratory health result")
        with self._lock:
            if regression_detected and self._previous is not None:
                failed = self._active
                self._active, self._previous = self._previous, None
                self._events.append(("rollback", failed, "health_regression"))
                return True
            return False

    def snapshot(self):
        with self._lock:
            return self._active, self._previous, tuple(self._events)
