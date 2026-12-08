// This is an operation-type prefilter, not an authorization or sync decision.
// Callers must independently enforce access, lease, secure storage and server rules.
const operationRules = Object.freeze({
  createAppointment: "pending-server-validation",
  modifyAppointment: "owner-or-owner-approval-request",
  cancelAppointment: "owner-or-owner-approval-request",
  deleteAppointment: "owner-or-owner-approval-request",
  addOwnComment: "own-comment-only",
  editOwnComment: "own-comment-only",
  acknowledge: "pending-server-validation",
  markDone: "pending-server-validation",
  prepareDelegation: "pending-server-validation",
  prepareApproval: "original-owner-online-reauthentication",
});

/** Returns a preparation constraint, or null for anything outside the approved matrix. */
export function offlineOperationRule(operation) {
  if (typeof operation !== "string" || !Object.hasOwn(operationRules, operation)) {
    return null;
  }
  return operationRules[operation];
}
