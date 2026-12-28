"""Solo experimento: crea su propio Redis sin TCP ni persistencia en un directorio temporal."""
import concurrent.futures
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import unittest

SCRIPT = Path(__file__).with_name('coordinator.lua').read_text(encoding='utf-8-sig')
SERVER = os.environ['EXPERIMENT_REDIS_SERVER']


def command(path, *args):
    with socket.socket(socket.AF_UNIX) as sock:
        sock.settimeout(5)
        sock.connect(path)
        encoded = [str(a).encode() for a in args]
        sock.sendall(b'*%d\r\n' % len(encoded) + b''.join(b'$%d\r\n' % len(a) + a + b'\r\n' for a in encoded))
        reader = sock.makefile('rb')
        def read():
            line = reader.readline()
            if not line.endswith(b'\r\n'):
                raise RuntimeError('incomplete response')
            kind, value = line[:1], line[1:-2]
            if kind == b'-':
                raise RuntimeError(value.decode())
            if kind == b'+':
                return value.decode()
            if kind == b':':
                return int(value)
            if kind == b'$':
                n = int(value)
                if n < 0: return None
                result = reader.read(n)
                if len(result) != n or reader.read(2) != b'\r\n': raise RuntimeError('incomplete bulk')
                return result.decode()
            if kind == b'*': return [read() for _ in range(int(value))]
            raise RuntimeError('bad response')
        return read()


class Coordinator(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix='ml08-redis-', dir='/tmp')
        cls.path = os.path.join(cls.tmp.name, 'r.sock')
        cls.proc = subprocess.Popen([SERVER, '--port', '0', '--unixsocket', cls.path,
                                     '--unixsocketperm', '700', '--save', '',
                                     '--appendonly', 'no', '--dir', cls.tmp.name],
                                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                    stderr=subprocess.DEVNULL)
        for _ in range(100):
            if cls.proc.poll() is not None: raise RuntimeError('Redis exited at startup')
            if os.path.exists(cls.path):
                try:
                    if command(cls.path, 'PING') == 'PONG': break
                except OSError: pass
            time.sleep(.02)
        else: raise RuntimeError('Redis startup timed out')

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=5)
        cls.tmp.cleanup()

    def setUp(self):
        command(self.path, 'FLUSHDB')  # Solo la instancia efímera creada por este proceso.
        self.assertEqual(self.call('init', 'epoch1'), ['OK'])

    def call(self, *args):
        return command(self.path, 'EVAL', SCRIPT, 1, 'experiment', *args)

    def state(self):
        return json.loads(command(self.path, 'GET', 'experiment'))

    def concurrent(self, calls):
        with concurrent.futures.ThreadPoolExecutor(max_workers=40) as pool:
            return list(pool.map(lambda args: self.call(*args), calls))

    def test_aggregate_account_and_global_limits(self):
        results = self.concurrent([('admit', 'j%d' % i, 'account') for i in range(50)])
        self.assertEqual(results.count(['OK']), 5)
        results = self.concurrent([('admit', 'k%d' % i, 'a%d' % (i % 10)) for i in range(100)])
        self.assertEqual(results.count(['OK']), 15)
        self.assertEqual(len(self.state()['queue']), 20)
        self.assertEqual(self.concurrent([('promote', 'fifo')] * 30).count(['BLOCKED', 'running']), 29)
        self.assertEqual(len(self.state()['queue']), 19)

    def test_cancel_timeout_fence_and_confirmed_stop(self):
        self.call('admit', 'first', 'a')
        self.call('admit', 'second', 'b')
        _, job, generation = self.call('promote', 'fifo')
        self.assertEqual(self.call('cancel', job), ['OK', 'canceling'])
        self.assertEqual(self.call('promote', 'fifo'), ['BLOCKED', 'canceling'])
        self.assertEqual(self.call('finish', job, 'stale', 'stopped'), ['ERROR', 'fence'])
        self.assertEqual(self.call('finish', job, generation, 'stopped'), ['OK', 'canceled'])
        self.assertEqual(self.call('promote', 'fifo')[1], 'second')
        state = self.state(); state['active']['started'] -= 60001
        command(self.path, 'SET', 'experiment', json.dumps(state))
        self.assertEqual(self.call('sweep'), ['OK'])
        self.assertEqual(self.call('promote', 'fifo'), ['BLOCKED', 'timeout'])
        self.assertEqual(self.call('finish', 'second', state['active']['generation'], 'stopped'), ['OK', 'timeout'])

    def test_expiry_terminal_ttl_and_no_extension(self):
        self.call('admit', 'old', 'a')
        state = self.state(); state['queue'][0]['admitted'] -= 60001
        command(self.path, 'SET', 'experiment', json.dumps(state))
        self.call('sweep')
        key = 'experiment:terminal:old'
        self.assertEqual(json.loads(command(self.path, 'GET', key))['status'], 'expired')
        before = command(self.path, 'PTTL', key)
        command(self.path, 'GET', key)
        self.assertGreater(before, 895000)
        self.assertLessEqual(command(self.path, 'PTTL', key), before)
        self.assertEqual(self.call('admit', 'old', 'a'), ['ERROR', 'duplicate'])

    def test_delayed_sweep_uses_effective_expiration(self):
        self.assertEqual(self.call('admit', 'recent', 'a'), ['OK'])
        self.assertEqual(self.call('admit', 'old', 'b'), ['OK'])
        state = self.state()
        state['queue'][0]['admitted'] -= 120000
        state['queue'][1]['admitted'] -= 1000000
        command(self.path, 'SET', 'experiment', json.dumps(state))

        self.assertEqual(self.call('sweep'), ['OK'])
        self.assertEqual(self.call('promote', 'turn'), ['EMPTY'])
        recent_key = 'experiment:terminal:recent'
        recent = json.loads(command(self.path, 'GET', recent_key))
        self.assertEqual(recent['status'], 'expired')
        self.assertEqual(recent['ended'], state['queue'][0]['admitted'] + 60000)
        ttl = command(self.path, 'PTTL', recent_key)
        self.assertGreater(ttl, 835000)
        self.assertLessEqual(ttl, 840000)
        self.assertEqual(command(self.path, 'PTTL', 'experiment:terminal:old'), -2)

        self.assertEqual(self.call('admit', 'old', 'b'), ['OK'])
        state = self.state()
        state['queue'][0]['admitted'] -= 1000000
        command(self.path, 'SET', 'experiment', json.dumps(state))
        self.assertEqual(self.call('admit', 'old', 'b'), ['OK'])

    def test_restart_discards_pending_and_waits_for_old_worker(self):
        self.call('admit', 'one', 'a'); self.call('admit', 'two', 'b')
        _, _, gen = self.call('promote', 'fifo')
        self.assertEqual(self.call('restart', 'epoch2'), ['OK'])
        self.assertEqual(json.loads(command(self.path, 'GET', 'experiment:terminal:two'))['status'], 'interrupted')
        self.assertEqual(self.call('promote', 'fifo'), ['BLOCKED', 'interrupted'])
        self.assertEqual(self.call('finish', 'one', gen, 'stopped'), ['OK', 'interrupted'])
        self.assertEqual(self.call('finish', 'one', gen, 'stopped'), ['ERROR', 'fence'])

    def test_fifo_and_turn_are_candidates_only(self):
        for policy, expected in [('fifo', 'a2'), ('turn', 'b1')]:
            command(self.path, 'FLUSHDB'); self.call('init', 'epoch')
            for job, account in [('a1', 'a'), ('a2', 'a'), ('b1', 'b')]: self.call('admit', job, account)
            _, job, gen = self.call('promote', policy)
            self.call('finish', job, gen, 'stopped')
            self.assertEqual(self.call('promote', policy)[1], expected)
            self.assertEqual(self.call('promote', 'turn' if policy == 'fifo' else 'fifo'), ['ERROR', 'policy_changed'])

    def test_turn_rotates_all_pending_accounts_in_fifo_order_within_each(self):
        for job in ('a1', 'a2', 'b1', 'b2', 'c1', 'c2'):
            self.assertEqual(self.call('admit', job, job[0]), ['OK'])

        promoted = []
        for _ in range(6):
            status, job, gen = self.call('promote', 'turn')
            self.assertEqual(status, 'OK')
            promoted.append(job)
            self.assertEqual(self.call('finish', job, gen, 'stopped'), ['OK', 'completed'])

        self.assertEqual(promoted, ['a1', 'b1', 'c1', 'a2', 'b2', 'c2'])
        self.assertEqual(self.call('promote', 'turn'), ['EMPTY'])

    def test_concurrent_completion_and_cancellation(self):
        self.call('admit', 'one', 'a')
        self.call('admit', 'two', 'b')
        _, job, gen = self.call('promote', 'fifo')
        outcomes = self.concurrent([('finish', job, gen, 'stopped')] * 20)
        self.assertEqual(outcomes.count(['OK', 'completed']), 1)
        self.assertEqual(outcomes.count(['ERROR', 'fence']), 19)
        results = self.concurrent([('cancel', 'two')] * 20)
        self.assertEqual(results.count(['OK', 'canceled']), 1)
        self.assertEqual(results.count(['MISSING']), 19)
        self.assertEqual(self.call('promote', 'fifo'), ['EMPTY'])
    def test_uninitialized_and_corrupt_fail_closed(self):
        command(self.path, 'DEL', 'experiment')
        self.assertEqual(self.call('promote', 'fifo'), ['ERROR', 'uninitialized'])
        command(self.path, 'SET', 'experiment', 'invalid')
        self.assertEqual(self.call('admit', 'j', 'a'), ['ERROR', 'corrupt'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
