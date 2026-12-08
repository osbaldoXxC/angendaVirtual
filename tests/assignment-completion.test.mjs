import { strict as assert } from "node:assert";
import { test } from "node:test";
import { evaluateCurrentAssignmentCompletion } from "../apps/backend/src/assignment-completion.ts";

test("AP61/AP62 partial: all current assignments must have completed", () => {
  assert.equal(evaluateCurrentAssignmentCompletion([{ completed: true }, { completed: false }]), "incomplete");
  assert.equal(evaluateCurrentAssignmentCompletion([{ completed: true }, { completed: true }]), "all_completed");
});

test("AP1092/AP1093 partial: empty set requires an explicit owner action", () => {
  assert.equal(evaluateCurrentAssignmentCompletion([]), "owner_manual_required");
});

test("acknowledgement alone does not count as completion", () => {
  assert.equal(evaluateCurrentAssignmentCompletion([{ completed: false, acknowledged: true }]), "incomplete");
  assert.equal(evaluateCurrentAssignmentCompletion([{ completed: undefined }]), "incomplete");
});

test("incomplete snapshots cannot finalize", () => {
  assert.equal(evaluateCurrentAssignmentCompletion(new Array(1)), "incomplete");
});
