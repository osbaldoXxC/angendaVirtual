import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyNluPhaseDeadline } from "../src/nlu-deadline.mjs";

test("waiting and active phases expire at exactly 60 seconds from their own start", () => {
  for (const phase of ["waiting", "active"]) {
    assert.equal(classifyNluPhaseDeadline(phase, 1_000, 1_000), "within-limit");
    assert.equal(classifyNluPhaseDeadline(phase, 1_000, 60_999), "within-limit");
    assert.equal(classifyNluPhaseDeadline(phase, 1_000, 61_000), "expired");
    assert.equal(classifyNluPhaseDeadline(phase, 1_000, 61_001), "expired");
  }
  assert.equal(classifyNluPhaseDeadline("waiting", 0, 59_999), "within-limit");
  assert.equal(classifyNluPhaseDeadline("active", 59_999, 119_998), "within-limit");
  assert.equal(classifyNluPhaseDeadline("active", 59_999, 119_999), "expired");
});

test("invalid phases, unsafe clocks and backward time are unverifiable", () => {
  for (const [phase, start, now] of [
    ["terminal", 0, 0], [null, 0, 0], ["waiting", -1, 0], ["active", 1, 0],
    ["active", 0.5, 1], ["waiting", 0, Infinity], ["waiting", NaN, 1],
    ["active", 0, Number.MAX_SAFE_INTEGER + 1], ["waiting", "0", 0],
  ]) {
    assert.equal(classifyNluPhaseDeadline(phase, start, now), "unverifiable");
  }
});
