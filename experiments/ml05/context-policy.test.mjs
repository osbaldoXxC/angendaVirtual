import test from 'node:test';
import assert from 'node:assert/strict';
import { canReuseContext, isProposalWithinWindow } from './context-policy.mjs';

const identity = { actor: 'a', session: 's', dialogue: 'd', owner: 'o', scope: 'p' };
const base = { identity, currentIdentity: { ...identity }, lastValidInteraction: 1000, now: 1000, accessRevalidated: true, deleted: false };

test('AP976, AP977: context expires exactly at 30 minutes', () => {
  assert.equal(canReuseContext({ ...base, now: 1000 + 30 * 60_000 - 1 }), true);
  assert.equal(canReuseContext({ ...base, now: 1000 + 30 * 60_000 }), false);
});
test('AP979, AP994: every identity dimension must match and access be current', () => {
  for (const key of Object.keys(identity)) {
    assert.equal(canReuseContext({ ...base, currentIdentity: { ...identity, [key]: 'other' } }), false);
    assert.equal(canReuseContext({ ...base, currentIdentity: { ...identity, [key]: '' } }), false);
  }
  assert.equal(canReuseContext({ ...base, accessRevalidated: false }), false);
  assert.equal(canReuseContext({ ...base, accessRevalidated: undefined }), false);
  assert.equal(canReuseContext({ ...base, deleted: true }), false);
  assert.equal(canReuseContext({ ...base, deleted: undefined }), false);
});
test('AP980: proposal deadline is independent of context deadline', () => {
  const now = 1000 + 5 * 60_000;
  assert.equal(canReuseContext({ ...base, now }), true);
  assert.equal(isProposalWithinWindow({ createdAt: 1000, now: now - 1 }), true);
  assert.equal(isProposalWithinWindow({ createdAt: 1000, now }), false);
});
test('invalid or reversed clocks fail closed', () => {
  for (const now of [NaN, Infinity, -1, 999, 1000.5]) {
    assert.equal(canReuseContext({ ...base, now }), false);
    assert.equal(isProposalWithinWindow({ createdAt: 1000, now }), false);
  }
});
