let phase = "initial";
let live = false;
export function toInvalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function toExpired() {
  if (phase === "initial") {
    phase = "expired";
  }
}
export function toMissing() {
  if (phase === "initial") {
    phase = "missing";
  }
}
export function toInactive() {
  if (phase === "initial") {
    phase = "inactive";
  }
}
export function toPrivate() {
  if (phase === "initial") {
    phase = "private";
  }
}
export function toNoAssignment() {
  if (phase === "initial") {
    phase = "noAssignment";
  }
}
export function toDifferentRevision() {
  if (phase === "initial") {
    phase = "differentRevision";
  }
}
export function toPending() {
  if (phase === "initial") {
    phase = "pending";
  }
}
export function toDenied() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function toBatch() {
  if (phase === "initial") {
    phase = "batch";
  }
}
export function toRevoked() {
  if (phase === "initial") {
    phase = "revoked";
  }
}
export function toStale() {
  if (phase === "initial") {
    phase = "stale";
  }
}
export function toPast() {
  if (phase === "initial") {
    phase = "past";
  }
}
export function toCancelled() {
  if (phase === "initial") {
    phase = "cancelled";
  }
}
export function toCompleted() {
  if (phase === "initial") {
    phase = "completed";
  }
}
export function toDeleted() {
  if (phase === "initial") {
    phase = "deleted";
  }
}
export function toLimit() {
  if (phase === "initial") {
    phase = "limit";
  }
}
export function toLate() {
  if (phase === "initial") {
    phase = "late";
  }
}
export function toIncompatible() {
  if (phase === "initial") {
    phase = "incompatible";
  }
}
export function toScheduled() {
  if (phase === "initial") {
    phase = "scheduled";
    live = true;
  }
}
export function toRepeat() {
  if (phase === "scheduled") {
    phase = "repeat";
  }
}
export function toProcessing() {
  if (phase === "scheduled") {
    phase = "processing";
  }
}
export function toAttempted() {
  if (phase === "scheduled") {
    phase = "attempted";
  }
}
export function toDispatched() {
  if (phase === "scheduled") {
    phase = "dispatched";
  }
}
export function toMissingReminder() {
  if (phase === "scheduled") {
    phase = "missingReminder";
  }
}
export function toRemoved() {
  if (phase === "scheduled") {
    phase = "removed";
    live = false;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "scheduled" || live) &&
  (phase !== "attempted" || live) &&
  (phase !== "removed" || !live);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachInactive = () => phase !== "inactive";
/** @invariant */
export const reachPrivate = () => phase !== "private";
/** @invariant */
export const reachNoAssignment = () => phase !== "noAssignment";
/** @invariant */
export const reachDifferentRevision = () => phase !== "differentRevision";
/** @invariant */
export const reachPending = () => phase !== "pending";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachBatch = () => phase !== "batch";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachPast = () => phase !== "past";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachCompleted = () => phase !== "completed";
/** @invariant */
export const reachDeleted = () => phase !== "deleted";
/** @invariant */
export const reachLimit = () => phase !== "limit";
/** @invariant */
export const reachLate = () => phase !== "late";
/** @invariant */
export const reachIncompatible = () => phase !== "incompatible";
/** @invariant */
export const reachScheduled = () => phase !== "scheduled";
/** @invariant */
export const reachRepeat = () => phase !== "repeat";
/** @invariant */
export const reachProcessing = () => phase !== "processing";
/** @invariant */
export const reachAttempted = () => phase !== "attempted";
/** @invariant */
export const reachDispatched = () => phase !== "dispatched";
/** @invariant */
export const reachMissingReminder = () => phase !== "missingReminder";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
