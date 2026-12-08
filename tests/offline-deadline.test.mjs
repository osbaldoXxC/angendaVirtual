import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OFFLINE_LIMIT_MS, offlineDeadline } from '../apps/mobile/src/offline-deadline.mjs';

const hour = 60 * 60 * 1000;

test('168-hour boundary requires expiry', () => {
  assert.equal(offlineDeadline(OFFLINE_LIMIT_MS - 1).status, 'within-limit');
  assert.deepEqual(offlineDeadline(OFFLINE_LIMIT_MS), {
    status: 'expired', remainingMs: 0, warnings: [],
  });
  assert.equal(offlineDeadline(OFFLINE_LIMIT_MS + 1).status, 'expired');
});

test('warning thresholds are inclusive and never change the deadline', () => {
  assert.deepEqual(offlineDeadline(OFFLINE_LIMIT_MS - 48 * hour - 1).warnings, []);
  assert.deepEqual(offlineDeadline(OFFLINE_LIMIT_MS - 48 * hour).warnings, [48]);
  assert.deepEqual(offlineDeadline(OFFLINE_LIMIT_MS - 24 * hour).warnings, [48, 24]);
  assert.deepEqual(offlineDeadline(OFFLINE_LIMIT_MS - hour).warnings, [48, 24, 1]);
  assert.equal(offlineDeadline(OFFLINE_LIMIT_MS - hour).remainingMs, hour);
});

test('unverifiable elapsed time cannot appear within limit', () => {
  for (const value of [undefined, null, -1, NaN, Infinity, 0.5, '0', Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(offlineDeadline(value).status, 'unverifiable');
  }
});
