import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesSha256 } from '../experiments/ml07/sha256-check.mjs';

const abcHash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

test('AP933: compara SHA-256 de bytes y detecta alteraciones', () => {
  assert.equal(matchesSha256(Buffer.from('abc'), abcHash), true);
  assert.equal(matchesSha256(new Uint8Array([97, 98, 99]), abcHash.toUpperCase()), true);
  assert.equal(matchesSha256(Buffer.from('abd'), abcHash), false);
  assert.equal(matchesSha256(Buffer.from('abc'), '0'.repeat(64)), false);
});

test('rechaza entrada y referencia inválidas sin coerción', () => {
  for (const digest of ['', '0'.repeat(63), 'g'.repeat(64), `${abcHash}0`, null, 1]) {
    assert.equal(matchesSha256(Buffer.from('abc'), digest), false);
  }
  for (const bytes of ['abc', null, [97, 98, 99]]) {
    assert.equal(matchesSha256(bytes, abcHash), false);
  }
});

test('respeta el tramo exacto de un arreglo de bytes', () => {
  const bytes = new Uint8Array([0, 97, 98, 99, 0]);
  assert.equal(matchesSha256(bytes.subarray(1, 4), abcHash), true);
  assert.equal(matchesSha256(bytes, abcHash), false);
});
