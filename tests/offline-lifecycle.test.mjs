import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OFFLINE_LIMIT_MS } from '../apps/mobile/src/offline-deadline.mjs';
import { createOfflineLifecycle } from '../apps/mobile/src/offline-lifecycle.mjs';

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test('expiry blocks synchronously before purge and remains terminal', async () => {
  const events = [];
  const pending = deferred();
  const lifecycle = createOfflineLifecycle({
    clock: () => OFFLINE_LIMIT_MS,
    lock: (reason) => events.push(`lock:${reason}`),
    purge: (reason) => { events.push(`purge:${reason}`); return pending.promise; },
  });
  const result = lifecycle.check();
  await Promise.resolve();
  assert.deepEqual(events, ['lock:expired']);
  await Promise.resolve();
  assert.deepEqual(events, ['lock:expired', 'purge:expired']);
  assert.equal((await lifecycle.check()).status, 'blocked');
  pending.resolve(true);
  assert.equal((await result).status, 'purged');
  assert.equal((await lifecycle.check()).status, 'blocked');
});

test('disconnect checks the original elapsed time without extending it', async () => {
  let elapsed = OFFLINE_LIMIT_MS - 1;
  const lifecycle = createOfflineLifecycle({ clock: () => elapsed, lock() {}, purge: () => true });
  assert.equal((await lifecycle.disconnect()).remainingMs, 1);
  elapsed += 1;
  assert.equal((await lifecycle.disconnect()).reason, 'expired');
});

test('clock errors and invalid elapsed values block without asserting expiry', async () => {
  for (const clock of [() => { throw Error(); }, () => -1, () => Promise.reject(Error())]) {
    const events = [];
    const lifecycle = createOfflineLifecycle({ clock, lock: (r) => events.push(r), purge: () => events.push('purge') });
    assert.deepEqual(await lifecycle.check(), { status: 'blocked', reason: 'clock-unverifiable' });
    assert.deepEqual(events, ['clock-unverifiable']);
  }
});

test('logout and revocation block first, coalesce purge and never restore access', async () => {
  const pending = deferred();
  let calls = 0;
  const events = [];
  const lifecycle = createOfflineLifecycle({ clock: () => 0, lock: (r) => events.push(r), purge: () => { calls++; return pending.promise; } });
  const logout = lifecycle.logout();
  const revoke = lifecycle.revoke();
  assert.deepEqual(events, ['logout', 'revoked']);
  await Promise.resolve();
  assert.equal(calls, 1);
  pending.resolve(true);
  assert.equal((await logout).status, 'purged');
  assert.equal((await revoke).status, 'purged');
  assert.equal((await lifecycle.check()).status, 'blocked');
});

test('purge failure or missing explicit success keeps access blocked and allows retry', async () => {
  for (const failure of [() => false, () => undefined, () => { throw Error(); }, () => Promise.reject(Error())]) {
    let attempts = 0;
    const lifecycle = createOfflineLifecycle({ clock: () => 0, lock() {}, purge: () => ++attempts === 1 ? failure() : true });
    assert.equal((await lifecycle.logout()).status, 'blocked');
    assert.equal((await lifecycle.check()).status, 'blocked');
    assert.equal((await lifecycle.retryPurge()).status, 'purged');
    assert.equal(attempts, 2);
    assert.equal((await lifecycle.check()).status, 'blocked');
  }
});

test('background or logout invalidates an in-flight clock observation', async () => {
  for (const event of ['background', 'logout']) {
    const pending = deferred();
    const lifecycle = createOfflineLifecycle({ clock: () => pending.promise, lock() {}, purge: () => true });
    const check = lifecycle.check();
    const result = lifecycle[event]();
    pending.resolve(0);
    assert.equal((await check).reason, 'interrupted');
    await result;
  }
});

test('lock failure never reports successful purge; adapters are mandatory', async () => {
  assert.throws(() => createOfflineLifecycle({}), TypeError);
  const lifecycle = createOfflineLifecycle({ clock: () => 0, lock: () => { throw Error(); }, purge: () => true });
  assert.equal(lifecycle.background().reason, 'lock-failed');
  assert.equal((await lifecycle.logout()).status, 'blocked');
  assert.equal((await lifecycle.check()).status, 'blocked');
});
