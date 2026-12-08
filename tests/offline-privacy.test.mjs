import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOfflinePrivacy } from '../apps/mobile/src/offline-privacy.mjs';
import { OFFLINE_LIMIT_MS } from '../apps/mobile/src/offline-deadline.mjs';

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
function fixture({ authenticate = () => true, clock = () => 0, purge = () => true } = {}) {
  let listener;
  const visibility = [];
  const appState = { currentState: 'active', addEventListener(_event, callback) {
    listener = callback;
    return { remove() {} };
  } };
  const controller = createOfflinePrivacy({ appState, authenticate, clock, purge,
    onVisibilityChange: (value) => visibility.push(value) });
  return { controller, visibility, emit: (state) => listener(state) };
}

test('deadline alone never reveals; authentication and a valid check are both required', async () => {
  const f = fixture();
  assert.equal(await f.controller.check(), false);
  assert.equal(f.controller.mayReveal(), false);
  assert.equal(await f.controller.unlock(), true);
  assert.equal(await f.controller.check(), true);
  f.emit('background');
  assert.equal(f.visibility.at(-1), false);
  assert.equal(f.controller.mayReveal(), false);
  f.emit('active');
  assert.equal(await f.controller.check(), false);
  assert.equal(await f.controller.unlock(), true);
});

test('expiry blocks before purge, including when reached during authentication', async () => {
  const auth = deferred();
  let elapsed = 0;
  const events = [];
  const f = fixture({ authenticate: () => auth.promise, clock: () => elapsed,
    purge: () => { events.push('purge'); return true; } });
  const attempt = f.controller.unlock();
  await Promise.resolve();
  elapsed = OFFLINE_LIMIT_MS;
  auth.resolve(true);
  assert.equal(await attempt, false);
  assert.equal(f.visibility.includes(true), false);
  assert.deepEqual(events, ['purge']);
  assert.equal(await f.controller.unlock(), false);
});

test('background, logout and revoke discard late authentication and clock results', async () => {
  for (const event of ['background', 'logout', 'revoke']) {
    for (const stage of ['auth', 'clock']) {
      const pending = deferred();
      const f = fixture({ authenticate: () => stage === 'auth' ? pending.promise : true,
        clock: () => stage === 'clock' ? pending.promise : 0 });
      const attempt = f.controller.unlock();
      for (let i = 0; i < 8; i++) await Promise.resolve();
      const interrupted = f.controller[event]();
      pending.resolve(stage === 'auth' ? true : 0);
      await interrupted;
      assert.equal(await attempt, false, `${event}/${stage}`);
      assert.equal(f.controller.mayReveal(), false);
      assert.equal(f.visibility.includes(true), false);
    }
  }
});

test('expiry, clock errors, auth failures and failed purge fail closed', async () => {
  for (const clock of [() => OFFLINE_LIMIT_MS, () => -1, () => { throw Error(); }, () => Promise.reject(Error())]) {
    const f = fixture({ clock, purge: () => false });
    assert.equal(await f.controller.unlock(), false);
    assert.equal(f.controller.mayReveal(), false);
  }
  for (const authenticate of [() => false, () => { throw Error(); }, () => Promise.reject(Error())]) {
    const f = fixture({ authenticate });
    assert.equal(await f.controller.unlock(), false);
    assert.equal(f.visibility.includes(true), false);
  }
  let elapsed = 0;
  const f = fixture({ clock: () => elapsed, purge: () => false });
  assert.equal(await f.controller.unlock(), true);
  elapsed = OFFLINE_LIMIT_MS;
  assert.equal(await f.controller.check(), false);
  assert.equal(f.visibility.at(-1), false);
  assert.equal(await f.controller.retryPurge().then((x) => x.status), 'blocked');
});
