import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecodedDurationLimit } from '../apps/backend/src/stt/decoded-duration-limit.mjs';

test('AP411 y AP412: 60 segundos exactos y un cuadro adicional', () => {
  const limit = createDecodedDurationLimit(48000);
  assert.equal(limit.addFrames(48000 * 30), true);
  assert.equal(limit.addFrames(48000 * 30), true);
  assert.equal(limit.addFrames(1), false);
  assert.equal(limit.addFrames(0), false);
});

test('AP865 y AP879: duración decodificada acumulada independientemente de bytes', () => {
  const limit = createDecodedDurationLimit(8000);
  assert.equal(limit.addFrames(479999), true);
  assert.equal(limit.addFrames(2), false);
});

test('entrada inválida falla de forma permanente sin aceptar valores ambiguos', () => {
  for (const value of [0, -1, 1.5, NaN, Infinity, '8000', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => createDecodedDurationLimit(value), TypeError);
  }
  for (const value of [-1, 1.5, NaN, Infinity, '1', Number.MAX_SAFE_INTEGER + 1]) {
    const limit = createDecodedDurationLimit(8000);
    assert.equal(limit.addFrames(value), false);
    assert.equal(limit.addFrames(1), false);
  }
  assert.equal(createDecodedDurationLimit(8000).addFrames(0), true);
});

test('acumulación exacta sin desbordamiento numérico', () => {
  const rate = Number.MAX_SAFE_INTEGER;
  const limit = createDecodedDurationLimit(rate);
  for (let i = 0; i < 60; i++) assert.equal(limit.addFrames(rate), true);
  assert.equal(limit.addFrames(1), false);
});
