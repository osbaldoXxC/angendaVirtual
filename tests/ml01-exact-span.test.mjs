import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesExactSpan } from '../experiments/ml01/exact-span.mjs';

test('reconstruye spans mediante puntos de código, con fin exclusivo', () => {
  const text = '😀 café';
  assert.equal(matchesExactSpan(text, 2, 6, 'café'), true);
  assert.equal(matchesExactSpan(text, 3, 7, 'café'), false);
  assert.equal(matchesExactSpan(text, 0, 1, '😀'), true);
});

test('conserva exactamente los puntos originales sin normalización', () => {
  const text = 'e\u0301 x';
  assert.equal(matchesExactSpan(text, 0, 2, 'e\u0301'), true);
  assert.equal(matchesExactSpan(text, 0, 2, 'é'), false);
  assert.equal(matchesExactSpan(text, 3, 4, 'x'), true);
});

test('rechaza valores o límites inválidos sin truncar', () => {
  for (const [text, start, end, value] of [
    [null, 0, 1, 'a'], ['a', 0, 1, null], ['a', -1, 1, 'a'],
    ['a', 0, 0, ''], ['a', 1, 0, 'a'], ['a', 0, 2, 'a'],
    ['a', 0.5, 1, 'a'], ['a', 0, NaN, 'a'], ['a', '0', 1, 'a'],
    ['a', 0, 1, 'b'],
  ]) {
    assert.equal(matchesExactSpan(text, start, end, value), false);
  }
});
