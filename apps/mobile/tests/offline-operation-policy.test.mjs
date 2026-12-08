import { test } from "node:test";
import assert from "node:assert/strict";
import { offlineOperationRule } from "../src/offline/operation-policy.mjs";

test("approved operations are classified as pending and retain their specific constraints", () => {
  for (const operation of ["createAppointment", "acknowledge", "markDone", "prepareDelegation"]) {
    assert.equal(offlineOperationRule(operation), "pending-server-validation");
  }
  for (const operation of ["modifyAppointment", "cancelAppointment", "deleteAppointment"]) {
    assert.equal(offlineOperationRule(operation), "owner-or-owner-approval-request");
  }
  for (const operation of ["addOwnComment", "editOwnComment"]) {
    assert.equal(offlineOperationRule(operation), "own-comment-only");
  }
  assert.equal(offlineOperationRule("prepareApproval"), "original-owner-online-reauthentication");
});

test("unknown operations, inherited names and malformed inputs are rejected", () => {
  for (const operation of [
    "restoreAppointment", "deleteComment", "editOtherComment", "manageCatalog", "voiceCommand",
    "approve", "toString", "constructor", "__proto__", "", null, undefined, 1, {},
  ]) {
    assert.equal(offlineOperationRule(operation), null);
  }
});
