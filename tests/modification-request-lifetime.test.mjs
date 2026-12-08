import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  isModificationRequestWithinLifetime,
  modificationRequestDeadline,
} from "../apps/backend/src/modification-request-lifetime.ts";

const created = new Date("2026-01-01T12:00:00.000Z");
const deadline = Date.parse("2026-01-08T12:00:00.000Z");

test("AP1101: the deadline is exactly seven days after server creation", () => {
  assert.equal(modificationRequestDeadline(created).getTime(), deadline);
  assert.equal(isModificationRequestWithinLifetime(created, new Date(deadline - 1)), true);
  assert.equal(isModificationRequestWithinLifetime(created, new Date(deadline)), false);
  assert.equal(isModificationRequestWithinLifetime(created, new Date(deadline + 1)), false);
});

test("AP1102/AP1103 partial: deadline check is independent of jobs and repeated reads", () => {
  assert.equal(isModificationRequestWithinLifetime(created, new Date(deadline + 1)), false);
  assert.equal(isModificationRequestWithinLifetime(created, new Date(deadline - 1)), true);
  assert.equal(isModificationRequestWithinLifetime(created, new Date(deadline + 1)), false);
  assert.equal(modificationRequestDeadline(created).getTime(), deadline);
});

test("invalid or inconsistent times fail closed", () => {
  assert.throws(() => modificationRequestDeadline(new Date(NaN)), RangeError);
  assert.throws(() => modificationRequestDeadline(new Date(8640000000000000)), RangeError);
  assert.equal(isModificationRequestWithinLifetime(created, new Date(NaN)), false);
  assert.equal(isModificationRequestWithinLifetime(new Date(NaN), created), false);
  assert.equal(isModificationRequestWithinLifetime(created, new Date(created.getTime() - 1)), false);
  assert.equal(isModificationRequestWithinLifetime(new Date(8640000000000000), new Date(8640000000000000)), false);
});
