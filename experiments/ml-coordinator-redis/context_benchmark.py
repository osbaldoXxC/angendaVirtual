"""Experimento de contexto ficticio; Redis propio efímero y reloj lógico controlado."""
import concurrent.futures
import hashlib
import json
import platform
import random
import sys
import threading
import time
import tracemalloc
from pathlib import Path

from test_coordinator import Coordinator, command

SEED = 10805
IDLE_MS = 30 * 60 * 1000
LIMITS = (4, 8, 16)  # Alternativas experimentales, no decisiones de producto.
OUTPUT = Path(__file__).with_name('context-benchmark-results.json')
REVISION_KEY = 'context-experiment:revision'
LUA = r'''
local key, op, now, expected, value, cap = KEYS[1], ARGV[1], tonumber(ARGV[2]), tonumber(ARGV[3]), tonumber(ARGV[4]), tonumber(ARGV[5])
if not now or not expected or not value or not cap or cap < 1 or cap > 16 then return redis.error_reply('input') end
local raw = redis.call('GET', key)
local state = false
if raw then
  local ok, decoded = pcall(cjson.decode, raw)
  if not ok or type(decoded) ~= 'table' or type(decoded.rev) ~= 'number' or type(decoded.last) ~= 'number' or type(decoded.turns) ~= 'table' then return redis.error_reply('corrupt') end
  state = decoded
  if now < state.last then return redis.error_reply('clock') end
  if now - state.last >= 1800000 then redis.call('DEL', key); state = false end
end
if op == 'read' then
  if not state then return cjson.encode({status='missing', rev=0, turns={}}) end
  return cjson.encode({status='ok', rev=state.rev, turns=state.turns})
elseif op == 'write' then
  local rev = state and state.rev or 0
  if rev ~= expected then return cjson.encode({status='conflict', rev=rev, turns={}}) end
  -- La secuencia conserva revisiones únicas aunque haya caducado la clave del contexto.
  local next_rev = redis.call('INCR', KEYS[2])
  if next_rev > 99999999999999 then return redis.error_reply('revision_exhausted') end
  if not state then state = {turns={}} end
  state.rev = next_rev; state.last = now
  state.turns[#state.turns + 1] = value
  while #state.turns > cap do table.remove(state.turns, 1) end
  redis.call('SET', key, cjson.encode(state), 'PX', 1800000)
  return cjson.encode({status='ok', rev=state.rev, turns=state.turns})
end
return redis.error_reply('operation')
'''


def normalized(result):
    # cjson representa arreglos vacíos como objeto vacío.
    if result['turns'] == {}: result['turns'] = []
    return result


def context_key(scope):
    encoded = json.dumps(scope, separators=(',', ':')).encode()
    return 'context-experiment:scope:' + hashlib.sha256(encoded).hexdigest()


class Memory:
    def __init__(self, cap):
        self.states = {}
        self.cap = cap
        self.lock = threading.Lock()
        self.revision = 0

    def call(self, scope, op, now, expected=0, value=0):
        with self.lock:
            return self._call(scope, op, now, expected, value)
    def _call(self, scope, op, now, expected, value):
        state = self.states.get(scope)
        if state and now < state['last']: raise RuntimeError('clock')
        if state and now - state['last'] >= IDLE_MS:
            del self.states[scope]; state = None
        if op == 'read':
            return {'status': 'ok', 'rev': state['rev'], 'turns': state['turns'][:]} if state else {'status': 'missing', 'rev': 0, 'turns': []}
        rev = state['rev'] if state else 0
        if rev != expected: return {'status': 'conflict', 'rev': rev, 'turns': []}
        if self.revision >= 99999999999999: raise RuntimeError('revision_exhausted')
        self.revision += 1
        if not state: state = {'turns': []}; self.states[scope] = state
        state['rev'] = self.revision; state['last'] = now
        state['turns'] = (state['turns'] + [value])[-self.cap:]
        return {'status': 'ok', 'rev': state['rev'], 'turns': state['turns'][:]}


class Redis:
    def __init__(self, path, cap): self.path, self.cap = path, cap
    def call(self, scope, op, now, expected=0, value=0):
        return normalized(json.loads(command(self.path, 'EVAL', LUA, 2, context_key(scope),
                                             REVISION_KEY, op, now, expected, value, self.cap)))


def server_info(path, group):
    return dict(line.split(':', 1) for line in command(path, 'INFO', group).splitlines()
                if ':' in line and not line.startswith('#'))


def workload():
    rng = random.Random(SEED)
    scopes = [('actor_%d' % i, 'owner_%d' % i, 'session_%d' % i, 'dialog_%d' % i) for i in range(10)]
    trace = []
    revisions = list(range(1, len(scopes) + 1))
    next_revision = len(scopes) + 1
    now = 1000000
    for i in range(10):
        trace.append((scopes[i], 'write', now, 0, i))
    for index in range(1000):
        now += rng.randrange(1, 20)
        i = rng.randrange(10)
        if index % 4 == 0:
            trace.append((scopes[i], 'read', now, 0, 0))
        else:
            trace.append((scopes[i], 'write', now, revisions[i], index + 10))
            revisions[i] = next_revision
            next_revision += 1
    # Competencia de dos escritores con la misma revisión; el segundo debe fallar.
    trace.append((scopes[0], 'write', now + 1, revisions[0], 2001))
    trace.append((scopes[0], 'write', now + 2, revisions[0], 2002))
    # Un alcance diferente no hidrata datos, aunque comparta actor y propietario.
    trace.append(((scopes[0][0], scopes[0][1], 'other_session', scopes[0][3]), 'read', now + 3, 0, 0))
    # Leer justo antes del vencimiento no lo extiende; inmediatamente después falta.
    trace.append((scopes[0], 'read', now + 1 + IDLE_MS - 1, 0, 0))
    trace.append((scopes[0], 'read', now + 1 + IDLE_MS, 0, 0))
    return trace


def execute(backend, trace):
    tracemalloc.start()
    start = time.perf_counter_ns()
    latencies = []
    results = []
    for args in trace:
        before = time.perf_counter_ns()
        results.append(backend.call(*args))
        latencies.append((time.perf_counter_ns() - before) / 1e6)
    duration = (time.perf_counter_ns() - start) / 1e6
    current, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    return results, {'duration_ms': round(duration, 3), 'mean_operation_ms': round(sum(latencies)/len(latencies), 4),
                     'max_operation_ms': round(max(latencies), 4),
                     'python_traced_current_bytes': current, 'python_traced_peak_bytes': peak}


def check_expired_revision(backend, scope, *, physical_expiry=False):
    previous = backend.call(scope, 'write', 0, 0, 1)
    if physical_expiry:
        assert command(backend.path, 'PEXPIREAT', context_key(scope), 1) == 1
        assert command(backend.path, 'PTTL', context_key(scope)) == -2
    reopened_at = 1 if physical_expiry else IDLE_MS
    assert backend.call(scope, 'read', reopened_at) == {'status': 'missing', 'rev': 0, 'turns': []}
    assert backend.call(scope, 'write', reopened_at, previous['rev'], 999)['status'] == 'conflict'
    reopened = backend.call(scope, 'write', reopened_at, 0, 2)
    assert reopened['status'] == 'ok' and reopened['turns'] == [2]
    stale = backend.call(scope, 'write', reopened_at + 1, previous['rev'], 999)
    assert stale == {'status': 'conflict', 'rev': reopened['rev'], 'turns': []}
    current = backend.call(scope, 'write', reopened_at + 1, reopened['rev'], 3)
    assert current['status'] == 'ok' and current['turns'] == [2, 3]


def check_scope_isolation(backend):
    first = ('actor|owner', 'a', 'session', 'dialog')
    second = ('actor', 'owner|a', 'session', 'dialog')
    assert backend.call(first, 'write', 0, 0, 1)['status'] == 'ok'
    assert backend.call(second, 'read', 0) == {'status': 'missing', 'rev': 0, 'turns': []}
    assert backend.call(second, 'write', 0, 0, 2)['status'] == 'ok'
    assert backend.call(first, 'read', 1)['turns'] == [1]
    assert backend.call(second, 'read', 1)['turns'] == [2]


def main():
    Coordinator.setUpClass()
    try:
        path = Coordinator.path
        results = []
        for cap in LIMITS:
            command(path, 'FLUSHDB')  # Solo el servidor efímero recién creado por este proceso.
            trace = workload()
            cpu_before = server_info(path, 'cpu'); mem_before = server_info(path, 'memory')
            memory_result, memory_metrics = execute(Memory(cap), trace)
            redis_result, redis_metrics = execute(Redis(path, cap), trace)
            cpu_after = server_info(path, 'cpu'); mem_after = server_info(path, 'memory')
            if memory_result != redis_result: raise AssertionError('backend divergence')
            if [r['status'] for r in redis_result[-5:]] != ['ok', 'conflict', 'missing', 'ok', 'missing']:
                raise AssertionError('revision, isolation, hydration or idle expiry failed')
            scope = ('race_actor', 'race_owner', 'race_session', 'race_dialog')
            for backend in (Memory(cap), Redis(path, cap)):
                initial = backend.call(scope, 'write', 1000, 0, 1)
                assert initial['status'] == 'ok'
                with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
                    statuses = list(pool.map(
                        lambda n: backend.call(scope, 'write', 1001, initial['rev'], n)['status'],
                        range(12),
                    ))
                if statuses.count('ok') != 1 or statuses.count('conflict') != 11:
                    raise AssertionError('revision race')
                check_scope_isolation(backend)
                check_expired_revision(backend, ('idle_actor', 'idle_owner', 'idle_session', 'idle_dialog'))
            check_expired_revision(Redis(path, cap),
                                   ('ttl_actor', 'ttl_owner', 'ttl_session', 'ttl_dialog'),
                                   physical_expiry=True)
            ttl_key = context_key(scope)
            ttl_before = command(path, 'PTTL', ttl_key)
            Redis(path, cap).call(scope, 'read', 1002)
            ttl_after = command(path, 'PTTL', ttl_key)
            if not 0 < ttl_after <= ttl_before <= IDLE_MS:
                raise AssertionError('TTL was extended or missing')
            results.append({'turn_limit_candidate': cap, 'operations': len(trace),
                            'functional_checks': {'equal_responses': True, 'stale_revision_rejected': True,
                                                  'different_session_isolated': True, 'concurrent_revision_race_1_of_12': True,
                                                  'delimiters_do_not_alias_scopes': True,
                                                  'stale_revision_rejected_after_idle_reopen': True,
                                                  'stale_revision_rejected_after_redis_ttl_reopen': True,
                                                  'redis_ttl_not_extended_by_read': True,
                                                  'read_did_not_extend_idle_deadline': True},
                            'ram_candidate': memory_metrics, 'redis_candidate': redis_metrics,
                            'redis_cpu_seconds_delta': {k: round(float(cpu_after[k]) - float(cpu_before[k]), 6)
                                                        for k in ('used_cpu_sys', 'used_cpu_user')},
                            'redis_memory_bytes': {'used_before': int(mem_before['used_memory']),
                                                   'used_after': int(mem_after['used_memory']),
                                                   'peak_since_server_start': int(mem_after['used_memory_peak'])}})
        data = {'seed': SEED, 'python': sys.version.split()[0], 'platform': platform.platform(),
                'redis_version': server_info(path, 'server')['redis_version'], 'accounts': 10,
                'scenario': '1000 lecturas/escrituras sintéticas con valores numéricos, revisión obsoleta, separación de sesión y vencimiento simulado por inactividad.',
                'limitations': 'Reloj lógico inyectado para 30 min y vencimiento físico de Redis forzado con PEXPIREAT; no se esperan 30 min reales. El contador de revisiones dura lo que dure la instancia del candidato. Sin contenido, evaluación semántica, autorización, revocación, persistencia, reinicios, múltiples procesos, fallos de red, ARM64 ni medición de RAM total del sistema. tracemalloc solo cubre memoria Python trazada e incluye resultados y conexiones; pico Redis es acumulado y no aislado por candidato. Una ejecución por alternativa sin selección ni umbrales.',
                'script_sha256': hashlib.sha256(Path(__file__).read_text(encoding='utf-8').encode()).hexdigest(),
                'results': results}
        OUTPUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print('PASS: respuestas iguales y validaciones de revisión, aislamiento y vencimiento simulado para', LIMITS)
        print('evidencia:', OUTPUT)
    finally:
        Coordinator.tearDownClass()


if __name__ == '__main__': main()
