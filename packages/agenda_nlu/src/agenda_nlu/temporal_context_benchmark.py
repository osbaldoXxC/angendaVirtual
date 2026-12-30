"""Offline ML05 measurement on synthetic structured dates, never a runtime store.

A turn is one explicit input (including edits or a negation). Evict whole
turns FIFO. A missing reference requires clarification, never a guessed date.
Measure retained and peak Python allocations separately from query latency.
This does not measure language understanding or select an operating limit.
"""
from collections import deque
import argparse
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
import gc
import json
import platform
import subprocess
from statistics import quantiles
from time import perf_counter_ns, sleep, monotonic
import tracemalloc
from uuid import UUID, uuid4

from .temporal_context import TemporalContext, begin_temporal_context, inspect_temporal_context
from .temporal_dialogue import TemporalScope
from .temporal_preparation import CivilDay, TemporalInput

_START = datetime(2026, 12, 17, 12, tzinfo=timezone.utc)
_ZONE = "America/Guatemala"


def _turns(length):
    # Each pair means (reference, day offset). The last two turns correct
    # the first date, introduce a second instruction and negate the second date.
    for index in range(length - 2):
        yield ((index, index),)
    yield ((0, 50), (length, 51))
    yield ((1, None),)


def _scope(index):
    return TemporalScope(*(str(UUID(int=4 * index + i)) for i in range(1, 5)))


def _day(offset):
    return date(2027, 1, 1) + timedelta(days=offset)


def _context(scope, day, instant):
    source = TemporalInput("DATE_ONLY", _ZONE, instant, civil_start=CivilDay(day))
    result = begin_temporal_context(scope, source, instant)
    if result.status != "ready" or result.context is None:
        raise ValueError("Invalid synthetic input")
    return result.context


def _window(index, length, limit, compact):
    scope = _scope(index)
    turns = deque(maxlen=limit)
    for number, inputs in enumerate(_turns(length)):
        instant = _START + timedelta(seconds=number)
        frame = {}
        for key, offset in inputs:
            if offset is None:
                frame[key] = None
            else:
                context = _context(scope, _day(offset), instant)
                frame[key] = (scope, _day(offset), instant) if compact else context
        turns.append(frame)
    return turns


def _lookup(turns, key, scope, now):
    for frame in reversed(turns):
        if key not in frame:
            continue
        entry = frame[key]
        if entry is None:
            return None
        # Compact form is only for synthetic absolute dates with one revision.
        context = entry if isinstance(entry, TemporalContext) else _context(*entry)
        checked = inspect_temporal_context(context, scope, 1, now, _ZONE)
        if checked.status == "ready" and checked.context is not None:
            return checked.context.draft.result.civil_start
        return None
    return None


def _checks(index, length):
    scope = _scope(index)
    now = _START + timedelta(minutes=1)
    yield 0, scope, now, _day(50)
    yield length, scope, now, _day(51)
    yield 1, scope, now, None
    for key in (2, length // 2, length - 3):
        yield key, scope, now, _day(key)
    for field in ("actor_id", "owner_id", "session_id", "dialogue_id"):
        yield 0, replace(scope, **{field: str(UUID(int=0))}), now, None
    yield 0, scope, _START + timedelta(seconds=length - 2, minutes=30), None


def measure(lengths, limit, compact):
    if not lengths or min(lengths) < 8 or limit < 1:
        raise ValueError("Invalid benchmark dimensions")
    gc.collect()
    owns_trace = not tracemalloc.is_tracing()
    if owns_trace:
        tracemalloc.start()
    try:
        windows = [_window(i, length, limit, compact) for i, length in enumerate(lengths)]
        # Never reset an embedding profiler or report its unrelated allocations.
        retained, peak = tracemalloc.get_traced_memory() if owns_trace else (None, None)
    finally:
        if owns_trace:
            tracemalloc.stop()
    latencies = []
    correct = missing = denied = critical = 0
    for index, (length, window) in enumerate(zip(lengths, windows, strict=True)):
        for key, scope, when, expected in _checks(index, length):
            start = perf_counter_ns()
            actual = _lookup(window, key, scope, when)
            latencies.append(perf_counter_ns() - start)
            if actual is None and expected is None:
                denied += 1
            elif actual is None:
                missing += 1
            elif actual == expected:
                correct += 1
            else:
                critical += 1
    return dict(limit=limit, compact=compact, retained_bytes=retained, peak_bytes=peak,
                p95_us=round(quantiles(latencies, n=100, method="inclusive")[94] / 1000, 2),
                correct=correct, missing=missing, denied=denied, critical=critical)


def compare_storage(redis_call, wait=sleep, now=monotonic):
    """Compare identical synthetic records. Redis adapter must be isolated.

    Timing includes client overhead. This protocol does not establish capacity,
    select an operating limit or authenticate a production Redis deployment.
    """
    namespace = "agenda-ap990-" + uuid4().hex
    keys = [f"{namespace}:{i}" for i in range(8)]
    records = [json.dumps({"scope": str(_scope(i)), "day": _day(i).isoformat()},
                          separators=(",", ":")) for i in range(len(keys))]
    ttl_seconds = 2
    memory = {}
    measurements = {}
    try:
        for label in ("ram", "redis"):
            samples = []
            for key, record in zip(keys, records, strict=True):
                start = perf_counter_ns()
                if label == "ram":
                    memory[key] = (record, now() + ttl_seconds)
                else:
                    if redis_call("SET", key, record, "EX", str(ttl_seconds)) != "OK":
                        raise RuntimeError("Redis SET failed")
                samples.append(perf_counter_ns() - start)
            denied = 0
            for i, key in enumerate(keys):
                start = perf_counter_ns()
                if label == "ram":
                    value, expires = memory[key]
                    value = value if now() < expires else None
                else:
                    value = redis_call("GET", key) or None
                if value != records[i]:
                    raise RuntimeError("Synthetic record mismatch or expired during load")
                # Authorization checks the complete scope after retrieval.
                if json.loads(value)["scope"] != str(_scope((i + 1) % len(keys))):
                    denied += 1
                samples.append(perf_counter_ns() - start)
            measurements[label] = {
                "p95_us": round(quantiles(samples, n=100, method="inclusive")[94] / 1000, 2),
                "operations": len(samples), "cross_scope_denied": denied,
            }
        wait(ttl_seconds + 0.1)
        memory_expired = all(now() >= memory[key][1] for key in keys)
        redis_expired = all(not redis_call("GET", key) for key in keys)
        if not memory_expired or not redis_expired:
            raise RuntimeError("Synthetic TTL did not expire")
        return {"workload_sha256": sha256("\n".join(records).encode()).hexdigest(),
                "ttl_seconds": ttl_seconds, "ttl_expired": True,
                "results": measurements}
    finally:
        redis_call("DEL", *keys)


def compare_redis_cli(binary, port):
    if not 1 <= port <= 65535:
        raise ValueError("Invalid Redis port")

    def call(*args):
        result = subprocess.run(
            [binary, "--raw", "-h", "127.0.0.1", "-p", str(port), *args],
            check=True, capture_output=True, text=True, timeout=10,
        )
        output = result.stdout.rstrip("\r\n")
        if output.startswith(("ERR ", "NOAUTH ", "WRONGTYPE ")):
            raise RuntimeError("Redis rejected command")
        return output

    return compare_storage(call)


def main():
    lengths = (8, 16, 32) * 32
    inputs = [(str(_scope(i)), list(_turns(n))) for i, n in enumerate(lengths)]
    digest = sha256(json.dumps(inputs, separators=(",", ":")).encode()).hexdigest()
    _window(0, 8, 4, False)  # Warm up timezone data outside the measurements.
    rows = [measure(lengths, limit, compact) for limit in (4, 8, 16, 32) for compact in (False, True)]
    print(json.dumps(dict(python=platform.python_version(), machine=platform.machine(),
                          dialogues=len(lengths), sha256=digest, results=rows)))
    if any(row["critical"] for row in rows):
        raise SystemExit("Incorrect date or unauthorized reference")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--redis-cli")
    parser.add_argument("--redis-port", type=int, default=6379)
    args = parser.parse_args()
    if args.redis_cli:
        print(json.dumps(compare_redis_cli(args.redis_cli, args.redis_port)))
    else:
        main()
