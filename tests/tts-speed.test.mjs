import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ttsSpeed } from '../packages/shared/src/tts-speed.mjs';

test('uses 1× when no preference exists', () => {
  assert.equal(ttsSpeed(), 1);
});

test('accepts all seven approved speeds without changing them', () => {
  for (const value of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]) {
    assert.equal(ttsSpeed(value), value);
  }
});

test('rejects values outside the exact set without rounding or coercion', () => {
  for (const value of [0, 0.49, 0.500001, 1.1, 1.999999, 2.01, Infinity, -Infinity, NaN, null, '1', true]) {
    assert.throws(() => ttsSpeed(value), RangeError);
  }
});
