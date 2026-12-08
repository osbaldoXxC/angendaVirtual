import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isReminderIntervalInRange } from '../apps/web/src/preferences/reminder-interval.mjs';

test('AP151–AP154: límites inclusivos de un minuto y 365 días', () => {
  assert.equal(isReminderIntervalInRange(60), true);
  assert.equal(isReminderIntervalInRange(59.999), false);
  assert.equal(isReminderIntervalInRange(365 * 24 * 60 * 60), true);
  assert.equal(isReminderIntervalInRange(365 * 24 * 60 * 60 + 0.001), false);
});

test('AP136–AP137: intervalo personalizado y entrada ambigua', () => {
  assert.equal(isReminderIntervalInRange(137.5), true);
  for (const value of [NaN, Infinity, -Infinity, '60', null, undefined]) {
    assert.equal(isReminderIntervalInRange(value), false);
  }
});
