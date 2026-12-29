"""Comparación local observacional; usa únicamente un Redis propio efímero."""
import hashlib
import json
import platform
import sys
from pathlib import Path
import random
import time

from test_coordinator import SCRIPT, Coordinator, command

SEED = 10808
OUTPUT = Path(__file__).with_name('benchmark-results.json')


def info(path, section):
    text = command(path, 'INFO', section)
    return dict(line.split(':', 1) for line in text.splitlines()
                if ':' in line and not line.startswith('#'))


def run(policy):
    Coordinator.setUpClass()
    try:
        c = Coordinator(methodName='runTest')
        c.setUp()
        rng = random.Random(SEED)
        accounts = ['account_%02d' % i for i in range(10)]
        rng.shuffle(accounts)
        jobs = []
        for account in accounts:
            for index in range(6):
                jobs.append({'id': '%s_job_%d' % (account, index), 'account': account,
                             'kind': 'NLU' if (int(account[-2:]) + index) % 2 == 0 else 'STT'})
        started = time.perf_counter_ns()
        cpu_before = info(c.path, 'cpu')
        memory_before = info(c.path, 'memory')
        backlog, admitted, attempts, promotions = [], {}, [], []
        stats = {a: {'submitted': 0, 'admitted': 0, 'promoted': 0,
                     'rejected_attempts': 0, 'wait_ms': [], 'submit_to_service_ms': []}
                 for a in sorted(accounts)}
        submit_time = {}

        def elapsed_ms(): return (time.perf_counter_ns() - started) / 1e6

        def admit(job):
            result = c.call('admit', job['id'], job['account'])
            t = elapsed_ms()
            attempts.append({'job': job['id'], 'account': job['account'],
                             'kind': job['kind'], 'at_ms': round(t, 3), 'result': result[0]})
            if result[0] == 'OK':
                admitted[job['id']] = (job, t)
                stats[job['account']]['admitted'] += 1
                return True
            if result != ['REJECTED', 'quota']:
                raise RuntimeError('unexpected admission: %r' % result)
            stats[job['account']]['rejected_attempts'] += 1
            return False

        for job in jobs:
            submit_time[job['id']] = elapsed_ms()
            stats[job['account']]['submitted'] += 1
            if not admit(job): backlog.append(job)

        max_pending = len(c.state()['queue'])
        max_per_account = max((sum(j['account'] == a for j in c.state()['queue']) for a in accounts), default=0)
        while admitted or backlog:
            result = c.call('promote', policy)
            if result[0] != 'OK': raise RuntimeError('unexpected promotion: %r' % result)
            _, job_id, generation = result
            job, admission_time = admitted.pop(job_id)
            promoted_at = elapsed_ms()
            wait = promoted_at - admission_time
            total_wait = promoted_at - submit_time[job_id]
            account_stats = stats[job['account']]
            account_stats['promoted'] += 1
            account_stats['wait_ms'].append(round(wait, 3))
            account_stats['submit_to_service_ms'].append(round(total_wait, 3))
            promotions.append({'job': job_id, 'account': job['account'], 'kind': job['kind'],
                               'at_ms': round(promoted_at, 3), 'wait_ms': round(wait, 3),
                               'submit_to_service_ms': round(total_wait, 3)})
            if c.call('finish', job_id, generation, 'stopped') != ['OK', 'completed']:
                raise RuntimeError('finish failed')
            # Retries are workload generation, not automatic production retries.
            for index, candidate in enumerate(backlog):
                if admit(candidate):
                    backlog.pop(index)
                    break
            state = c.state()
            pending = len(state['queue'])
            max_pending = max(max_pending, pending)
            account_peak = max((sum(j['account'] == a for j in state['queue']) for a in accounts), default=0)
            max_per_account = max(max_per_account, account_peak)
            if pending > 20 or account_peak > 5: raise RuntimeError('quota exceeded')
        duration_ms = elapsed_ms()
        cpu_after = info(c.path, 'cpu')
        memory_after = info(c.path, 'memory')
        for account, values in stats.items():
            positions = [i + 1 for i, p in enumerate(promotions) if p['account'] == account]
            values['first_promotion_position'] = min(positions, default=None)
            values['promotions_in_first_10'] = sum(position <= 10 for position in positions)
            waits = values['wait_ms']
            totals = values['submit_to_service_ms']
            values['mean_wait_ms'] = round(sum(waits) / len(waits), 3) if waits else None
            values['max_wait_ms'] = max(waits, default=None)
            values['mean_submit_to_service_ms'] = round(sum(totals) / len(totals), 3) if totals else None
            values['max_submit_to_service_ms'] = max(totals, default=None)
        cpu_fields = ('used_cpu_sys', 'used_cpu_user', 'used_cpu_sys_children', 'used_cpu_user_children')
        return {'policy': policy, 'duration_ms': round(duration_ms, 3),
                'server_cpu_seconds_delta': {k: round(float(cpu_after[k]) - float(cpu_before[k]), 6)
                                             for k in cpu_fields},
                'server_memory_bytes': {'used_before': int(memory_before['used_memory']),
                                        'used_after': int(memory_after['used_memory']),
                                        'peak': int(memory_after['used_memory_peak'])},
                'redis_version': info(c.path, 'server')['redis_version'],
                'account_initial_order': accounts, 'max_pending_observed': max_pending,
                'max_pending_per_account_observed': max_per_account,
                'max_active_allowed': 1, 'account_metrics': stats,
                'admission_attempts_in_order': attempts, 'promotions_in_order': promotions}
    finally:
        Coordinator.tearDownClass()


def main():
    result = {'description': 'Carga sintética local; resultados observados, sin umbrales ni selección.',
              'seed': SEED, 'python': sys.version.split()[0], 'platform': platform.platform(),
              'lua_sha256': hashlib.sha256(SCRIPT.encode('utf-8')).hexdigest(),
              'accounts': 10, 'jobs_per_account': 6,
              'workload': 'Seis intentos por cuenta consecutivos, solicitudes rechazadas se vuelven a intentar en orden tras cada finalización; NLU/STT son etiquetas sin procesamiento.',
              'measurement': 'Reloj monotónico del cliente para tiempos; INFO CPU y memoria del servidor. No hay demoras artificiales ni inferencia real.',
              'limits': 'Una ejecución por política; sin ARM64, trabajo de audio, carga sostenida, fallos ni intervalos de confianza. Reintentos son solo generación de carga. CPU y memoria incluyen instrumentación y conexiones.',
              'results': [run('fifo'), run('turn')]}
    OUTPUT.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    for item in result['results']:
        print(item['policy'], 'duration_ms=', item['duration_ms'], 'promotions=', len(item['promotions_in_order']),
              'attempts=', len(item['admission_attempts_in_order']), 'max_pending=', item['max_pending_observed'])
    print('evidence:', OUTPUT)


if __name__ == '__main__':
    main()
