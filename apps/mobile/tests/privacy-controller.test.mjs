import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrivacyController } from '../src/privacy-controller.mjs';

function fixture(initial = 'active', authenticate = async () => true) {
  let listener;
  let removals = 0;
  const visibility = [];
  const appState = {
    currentState: initial,
    addEventListener(name, callback) {
      assert.equal(name, 'change');
      listener = callback;
      return { remove() { removals += 1; } };
    },
  };
  const controller = createPrivacyController({
    appState, authenticate, onVisibilityChange: (value) => visibility.push(value),
  });
  return { controller, visibility, emit: (state) => listener(state), removals: () => removals };
}

test('hides initially and immediately on leaving foreground; return needs another unlock', async () => {
  const f = fixture();
  assert.equal(f.controller.mayReveal(), false);
  assert.equal(f.visibility[0], false);
  assert.equal(await f.controller.unlock(), true);
  assert.equal(f.controller.mayReveal(), true);
  f.emit('inactive');
  assert.equal(f.visibility.at(-1), false);
  assert.equal(f.controller.mayReveal(), false);
  f.emit('active');
  assert.equal(f.controller.mayReveal(), false);
  assert.equal(await f.controller.unlock(), true);
});

test('stale OS result cannot reveal after background or explicit lock', async () => {
  for (const invalidate of [(f) => f.emit('background'), (f) => f.controller.lock()]) {
    let resolve;
    const f = fixture('active', () => new Promise((r) => { resolve = r; }));
    const attempt = f.controller.unlock();
    await Promise.resolve();
    invalidate(f);
    f.emit('active');
    resolve(true);
    assert.equal(await attempt, false);
    assert.equal(f.controller.mayReveal(), false);
    assert.equal(f.visibility.includes(true), false);
  }
});

test('only one prompt at a time and failure, rejection and non-boolean success stay locked', async () => {
  let resolve;
  let calls = 0;
  const f = fixture('active', () => { calls += 1; return new Promise((r) => { resolve = r; }); });
  const first = f.controller.unlock();
  assert.equal(await f.controller.unlock(), false);
  assert.equal(calls, 1);
  resolve({ success: true });
  assert.equal(await first, false);
  for (const auth of [() => false, () => { throw new Error('cancelled'); }, () => Promise.reject(new Error('failed'))]) {
    const failed = fixture('active', auth);
    assert.equal(await failed.controller.unlock(), false);
    assert.equal(failed.controller.mayReveal(), false);
  }
});

test('unknown initial state, deferred background, and disposal fail closed', async () => {
  let calls = 0;
  const f = fixture(null, () => { calls += 1; return true; });
  assert.equal(await f.controller.unlock(), false);
  f.emit('active');
  const attempt = f.controller.unlock();
  f.emit('background');
  assert.equal(await attempt, false);
  assert.equal(calls, 0);
  f.emit('active');
  const disposedAttempt = f.controller.unlock();
  f.controller.dispose();
  f.controller.dispose();
  assert.equal(await disposedAttempt, false);
  f.emit('active');
  assert.equal(await f.controller.unlock(), false);
  assert.equal(f.controller.mayReveal(), false);
  assert.equal(f.removals(), 1);
});

test('a state event during subscription wins over a stale currentState', async () => {
  const visibility = [];
  const controller = createPrivacyController({
    appState: {
      currentState: 'active',
      addEventListener(_name, callback) {
        callback('background');
        return { remove() {} };
      },
    },
    authenticate: async () => true,
    onVisibilityChange: (value) => visibility.push(value),
  });
  assert.equal(await controller.unlock(), false);
  assert.equal(visibility.includes(true), false);
});
