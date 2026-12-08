import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateAwsBudget } from "../src/aws-budget-calculation.mjs";

test("includes temporary AWS tests and taxes at the $18 boundary", () => {
  assert.deepEqual(calculateAwsBudget(1_500, 200, 99), { status: "within-limit", totalCents: 1_799 });
  assert.deepEqual(calculateAwsBudget(1_500, 200, 100), { status: "within-limit", totalCents: 1_800 });
  assert.deepEqual(calculateAwsBudget(1_500, 200, 101), { status: "over-limit", totalCents: 1_801 });
  assert.deepEqual(calculateAwsBudget(0, 0, 0), { status: "within-limit", totalCents: 0 });
});

test("missing, negative, fractional and unsafe amounts cannot produce a total", () => {
  for (const args of [
    [100, undefined, 0], [100, 0, null], [-1, 0, 0], [1.5, 0, 0],
    [0, NaN, 0], [0, 0, Infinity], ["100", 0, 0],
    [Number.MAX_SAFE_INTEGER + 1, 0, 0], [Number.MAX_SAFE_INTEGER, 1, 0],
  ]) {
    assert.deepEqual(calculateAwsBudget(...args), { status: "unverifiable" });
  }
});
