import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesExplicitInstant } from '../src/temporal-instant-choice.ts';

test('AP175: ambos instantes explícitos de la hora repetida coinciden', () => {
  const civil = '2024-11-03T01:30:00.123';
  assert.equal(matchesExplicitInstant(civil, 'America/New_York', '2024-11-03T05:30:00.123Z'), true);
  assert.equal(matchesExplicitInstant(civil, 'America/New_York', '2024-11-03T06:30:00.123Z'), true);
  assert.equal(matchesExplicitInstant(civil, 'America/New_York', '2024-11-03T07:30:00.123Z'), false);
  assert.equal(matchesExplicitInstant(civil, 'America/New_York', '2024-11-03T05:30:00.124Z'), false);
});

test('AP175: una hora inexistente no coincide con instantes cercanos', () => {
  const civil = '2024-03-10T02:30:00.000';
  assert.equal(matchesExplicitInstant(civil, 'America/New_York', '2024-03-10T06:30:00.000Z'), false);
  assert.equal(matchesExplicitInstant(civil, 'America/New_York', '2024-03-10T07:30:00.000Z'), false);
});

test('instante ordinario, UTC, medianoche y zona con desplazamiento fraccionario', () => {
  assert.equal(matchesExplicitInstant('2024-01-01T00:00:00.000', 'UTC', '2024-01-01T00:00:00.000Z'), true);
  assert.equal(matchesExplicitInstant('2024-01-01T05:45:00.000', 'Asia/Kathmandu', '2024-01-01T00:00:00.000Z'), true);
  assert.equal(matchesExplicitInstant('2023-12-31T19:00:00.000', 'America/New_York', '2024-01-01T00:00:00.000Z'), true);
});

test('rechaza zonas inválidas, offsets y ausencia de zona', () => {
  for (const zone of ['', 'Invalid/Zone', '+05:30', 'UTC+05:30', ' America/New_York', undefined]) {
    assert.throws(() => matchesExplicitInstant('2024-01-01T00:00:00.000', zone, '2024-01-01T00:00:00.000Z'), RangeError);
  }
});

test('rechaza fechas normalizadas, formatos incompletos y selección ausente', () => {
  const civil = '2024-01-01T00:00:00.000';
  const instant = `${civil}Z`;
  for (const value of ['2023-02-29T00:00:00.000', '2024-04-31T00:00:00.000', '2024-01-01T24:00:00.000', '0000-01-01T00:00:00.000', '2024-01-01T00:00:00', undefined]) {
    assert.throws(() => matchesExplicitInstant(value, 'UTC', instant), RangeError);
    assert.throws(() => matchesExplicitInstant(civil, 'UTC', value && `${value}Z`), RangeError);
  }
  for (const value of ['2024-01-01T00:00:00.000+00:00', '2024-01-01T00:00:00.000', '', undefined]) {
    assert.throws(() => matchesExplicitInstant(civil, 'UTC', value), RangeError);
  }
});
