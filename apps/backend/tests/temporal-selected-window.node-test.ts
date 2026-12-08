import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preflightSelectedOccurrences } from '../src/temporal-selected-window.ts';

const date = (year: number, month: number, day: number) => ({ year, month, day });

test('mensual integra ajuste nominal, ventana inclusiva y selección de instantes', () => {
  const result = preflightSelectedOccurrences({
    start: date(2024, 1, 31), through: date(2024, 3, 31), frequency: 'monthly',
    time: '09:00:00.000', timeZone: 'UTC', maxOccurrences: 3,
    selections: ['2024-01-31T09:00:00.000Z', '2024-02-29T09:00:00.000Z', '2024-03-31T09:00:00.000Z'],
  });
  assert.deepEqual(result.map((item) => item.civil), ['2024-01-31T09:00:00.000', '2024-02-29T09:00:00.000', '2024-03-31T09:00:00.000']);
});

test('DST repetido exige una selección válida para la ocurrencia afectada', () => {
  const input = { start: date(2024, 11, 2), through: date(2024, 11, 3), frequency: 'daily' as const,
    time: '01:30:00.000', timeZone: 'America/New_York', maxOccurrences: 2 };
  for (const chosen of ['2024-11-03T05:30:00.000Z', '2024-11-03T06:30:00.000Z']) {
    assert.equal(preflightSelectedOccurrences({ ...input, selections: ['2024-11-02T05:30:00.000Z', chosen] })[1]?.instant, chosen);
  }
  assert.throws(() => preflightSelectedOccurrences({ ...input, selections: ['2024-11-02T05:30:00.000Z'] }), RangeError);
  assert.throws(() => preflightSelectedOccurrences({ ...input, selections: ['2024-11-02T05:30:00.000Z', '2024-11-03T07:30:00.000Z'] }), RangeError);
});

test('DST inexistente impide devolver un resultado parcial', () => {
  assert.throws(() => preflightSelectedOccurrences({ start: date(2024, 3, 9), through: date(2024, 3, 10), frequency: 'daily',
    time: '02:30:00.000', timeZone: 'America/New_York', maxOccurrences: 2,
    selections: ['2024-03-09T07:30:00.000Z', '2024-03-10T07:30:00.000Z'] }), RangeError);
});

test('rechaza ventanas que exceden el presupuesto o tienen selecciones extra', () => {
  const input = { start: date(2024, 1, 1), through: date(2024, 1, 15), frequency: 'weekly' as const,
    time: '00:00:00.000', timeZone: 'UTC', maxOccurrences: 2,
    selections: ['2024-01-01T00:00:00.000Z', '2024-01-08T00:00:00.000Z'] };
  assert.throws(() => preflightSelectedOccurrences(input), /budget/);
  assert.throws(() => preflightSelectedOccurrences({ ...input, through: date(2024, 1, 1) }), /selection/);
  assert.throws(() => preflightSelectedOccurrences({ ...input, maxOccurrences: 1 }), /budget/);
});

test('valida zona y hora aun cuando la ventana no tenga ocurrencias', () => {
  const input = { start: date(2024, 1, 2), through: date(2024, 1, 1), frequency: 'daily' as const,
    time: '00:00:00.000', timeZone: 'UTC', maxOccurrences: 1, selections: [] };
  assert.deepEqual(preflightSelectedOccurrences(input), []);
  assert.throws(() => preflightSelectedOccurrences({ ...input, timeZone: 'Invalid/Zone' }), RangeError);
  assert.throws(() => preflightSelectedOccurrences({ ...input, time: '25:00:00.000' }), RangeError);
});
