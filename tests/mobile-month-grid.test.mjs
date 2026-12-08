import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthGrid } from '../apps/mobile/src/month-grid.mjs';

test('month begins on Monday and fills complete weeks', () => {
  assert.deepEqual(monthGrid(2026, 2), [
    [null, null, null, null, null, null, 1],
    [2, 3, 4, 5, 6, 7, 8],
    [9, 10, 11, 12, 13, 14, 15],
    [16, 17, 18, 19, 20, 21, 22],
    [23, 24, 25, 26, 27, 28, null],
  ]);
  assert.deepEqual(monthGrid(2021, 2)[0], [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(monthGrid(2021, 2).length, 4);
});

test('leap years, centuries, and six-week months retain every day once', () => {
  for (const [year, month, days] of [[2000, 2, 29], [1900, 2, 28], [2024, 2, 29], [2021, 5, 31], [1, 1, 31]]) {
    const weeks = monthGrid(year, month);
    assert.ok(weeks.every((week) => week.length === 7));
    assert.deepEqual(weeks.flat().filter((day) => day !== null), Array.from({ length: days }, (_, i) => i + 1));
  }
  assert.equal(monthGrid(2021, 5).length, 6);
});

test('rejects invalid calendar inputs', () => {
  for (const [year, month] of [[0, 1], [10000, 1], [2026, 0], [2026, 13], [2026.5, 1], [2026, NaN], ['2026', 1]]) {
    assert.throws(() => monthGrid(year, month), RangeError);
  }
});
