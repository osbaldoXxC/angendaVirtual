import { test } from 'node:test';
import assert from 'node:assert/strict';
import { intervalsOverlap, monthlyCivilOccurrences, monthlyNominalDay, simpleCivilOccurrences } from '../src/temporal-calculations.ts';

test('AP174: conserva el día nominal para meses posteriores y años bisiestos', () => {
  assert.deepEqual([1, 2, 3, 4].map((month) => monthlyNominalDay(2024, month, 31)), [31, 29, 31, 30]);
  assert.equal(monthlyNominalDay(2023, 2, 31), 28);
  assert.equal(monthlyNominalDay(1900, 2, 30), 28);
  assert.equal(monthlyNominalDay(2000, 2, 30), 29);
  assert.equal(monthlyNominalDay(2024, 2, 15), 15);
});

test('componentes civiles inválidos se rechazan', () => {
  for (const args of [[0, 1, 1], [10000, 1, 1], [2024, 0, 1], [2024, 13, 1], [2024, 1, 0], [2024, 1, 32], [2024, 1.5, 1]]) {
    assert.throws(() => monthlyNominalDay(...args), RangeError);
  }
});

test('AP1110: intervalos contiguos no se solapan y los interiores sí', () => {
  assert.equal(intervalsOverlap(1, 2, 2, 3), false);
  assert.equal(intervalsOverlap(2, 3, 1, 2), false);
  assert.equal(intervalsOverlap(1, 4, 2, 3), true);
  assert.equal(intervalsOverlap(2, 3, 1, 4), true);
  assert.equal(intervalsOverlap(1, 3, 2, 4), true);
  assert.equal(intervalsOverlap(1, 2, 3, 4), false);
});

test('intervalos vacíos, invertidos o no finitos se rechazan', () => {
  for (const args of [[1, 1, 2, 3], [2, 1, 2, 3], [1, 2, 3, 3], [1, 2, 4, 3], [NaN, 2, 3, 4], [1, Infinity, 3, 4]]) {
    assert.throws(() => intervalsOverlap(...args), RangeError);
  }
});

test('AP174 y AP1112: genera hasta el conteo y recupera el día nominal', () => {
  assert.deepEqual(monthlyCivilOccurrences(
    { year: 2024, month: 1, day: 31 }, { year: 2025, month: 12, day: 31 }, 4,
  ), [
    { year: 2024, month: 1, day: 31 }, { year: 2024, month: 2, day: 29 },
    { year: 2024, month: 3, day: 31 }, { year: 2024, month: 4, day: 30 },
  ]);
  assert.deepEqual(monthlyCivilOccurrences(
    { year: 2023, month: 12, day: 31 }, { year: 2024, month: 3, day: 31 }, 1,
  ), [{ year: 2023, month: 12, day: 31 }]);
});

test('AP1111: fecha final inclusiva sin generar fechas posteriores', () => {
  const start = { year: 2023, month: 1, day: 31 };
  assert.deepEqual(monthlyCivilOccurrences(start, { year: 2023, month: 2, day: 28 }, 5), [
    start, { year: 2023, month: 2, day: 28 },
  ]);
  assert.deepEqual(monthlyCivilOccurrences(start, { year: 2023, month: 2, day: 27 }, 5), [start]);
  assert.deepEqual(monthlyCivilOccurrences(start, { year: 2023, month: 1, day: 30 }, 5), []);
  assert.deepEqual(monthlyCivilOccurrences(
    { year: 9999, month: 12, day: 31 }, { year: 9999, month: 12, day: 31 }, 2,
  ), [{ year: 9999, month: 12, day: 31 }]);
});

test('la expansión exige fechas civiles válidas y un límite de conteo positivo', () => {
  const valid = { year: 2024, month: 1, day: 31 };
  for (const invalid of [
    { year: 2023, month: 2, day: 29 }, { year: 2024, month: 4, day: 31 },
    { year: 10000, month: 1, day: 1 }, { year: 2024, month: 1, day: 1.5 },
  ]) {
    assert.throws(() => monthlyCivilOccurrences(invalid, valid, 1), RangeError);
    assert.throws(() => monthlyCivilOccurrences(valid, invalid, 1), RangeError);
  }
  for (const count of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => monthlyCivilOccurrences(valid, valid, count), RangeError);
  }
});


test('expansión diaria y semanal civil incluye inicio y horizonte y respeta conteo', () => {
  const start = { year: 2024, month: 2, day: 28 };
  assert.deepEqual([...simpleCivilOccurrences(start, { year: 2024, month: 3, day: 1 }, 5, 'daily')], [
    start, { year: 2024, month: 2, day: 29 }, { year: 2024, month: 3, day: 1 },
  ]);
  assert.deepEqual([...simpleCivilOccurrences(start, { year: 2024, month: 3, day: 13 }, 2, 'weekly')], [
    start, { year: 2024, month: 3, day: 6 },
  ]);
  assert.deepEqual([...simpleCivilOccurrences(start, { year: 2024, month: 3, day: 6 }, 9, 'weekly')], [
    start, { year: 2024, month: 3, day: 6 },
  ]);
  assert.deepEqual([...simpleCivilOccurrences(start, { year: 2024, month: 2, day: 27 }, 1, 'daily')], []);
});

test('expansión civil cruza año y termina en el límite representable', () => {
  assert.deepEqual([...simpleCivilOccurrences({ year: 2023, month: 12, day: 30 }, { year: 2024, month: 1, day: 6 }, 3, 'weekly')], [
    { year: 2023, month: 12, day: 30 }, { year: 2024, month: 1, day: 6 },
  ]);
  assert.deepEqual([...simpleCivilOccurrences({ year: 9999, month: 12, day: 30 }, { year: 9999, month: 12, day: 31 }, 9, 'daily')], [
    { year: 9999, month: 12, day: 30 }, { year: 9999, month: 12, day: 31 },
  ]);
  assert.deepEqual([...simpleCivilOccurrences({ year: 9999, month: 12, day: 30 }, { year: 9999, month: 12, day: 31 }, 9, 'weekly')], [
    { year: 9999, month: 12, day: 30 },
  ]);
});

test('expansión simple valida entradas al iterar y permite consumo perezoso', () => {
  const valid = { year: 2024, month: 1, day: 1 };
  const invalid = { year: 2023, month: 2, day: 29 };
  assert.throws(() => [...simpleCivilOccurrences(invalid, valid, 1, 'daily')], RangeError);
  assert.throws(() => [...simpleCivilOccurrences(valid, invalid, 1, 'daily')], RangeError);
  for (const count of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => [...simpleCivilOccurrences(valid, valid, count, 'daily')], RangeError);
  }
  assert.throws(() => [...simpleCivilOccurrences(valid, valid, 1, 'monthly' as never)], RangeError);
  const dates = simpleCivilOccurrences(valid, { year: 9999, month: 12, day: 31 }, Number.MAX_SAFE_INTEGER, 'daily');
  assert.deepEqual(dates.next().value, valid);
  assert.deepEqual(dates.next().value, { year: 2024, month: 1, day: 2 });
  dates.return(undefined);
});
