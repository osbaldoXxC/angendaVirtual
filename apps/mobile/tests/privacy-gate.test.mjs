import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrivacyGate } from '../src/privacy-gate.mjs';

test('starts hidden and requires successful authentication in foreground', () => {
  const gate = createPrivacyGate();
  assert.equal(gate.mayReveal(), false);
  assert.equal(gate.beginUnlock(), null);
  gate.setAppState('active');
  const challenge = gate.beginUnlock();
  assert.equal(gate.completeUnlock(challenge, false), false);
  assert.equal(gate.mayReveal(), false);
  assert.equal(gate.completeUnlock(challenge, true), false);
  assert.equal(gate.completeUnlock(gate.beginUnlock(), true), true);
  assert.equal(gate.mayReveal(), true);
});

test('background and unknown states hide content and invalidate pending unlocks', () => {
  const gate = createPrivacyGate();
  gate.setAppState('active');
  const stale = gate.beginUnlock();
  gate.setAppState('background');
  gate.setAppState('active');
  assert.equal(gate.completeUnlock(stale, true), false);
  assert.equal(gate.completeUnlock(gate.beginUnlock(), true), true);
  gate.setAppState('inactive');
  assert.equal(gate.mayReveal(), false);
  gate.setAppState('active');
  assert.equal(gate.mayReveal(), false);
  gate.setAppState('unknown');
  assert.equal(gate.beginUnlock(), null);
});

test('only the latest challenge can unlock and explicit lock invalidates it', () => {
  const gate = createPrivacyGate();
  gate.setAppState('active');
  const old = gate.beginUnlock();
  const current = gate.beginUnlock();
  assert.equal(gate.completeUnlock(old, true), false);
  assert.equal(gate.completeUnlock(current, true), true);
  gate.lock();
  assert.equal(gate.mayReveal(), false);
  const pending = gate.beginUnlock();
  gate.lock();
  assert.equal(gate.completeUnlock(pending, true), false);
  assert.equal(gate.completeUnlock(null, true), false);
});
