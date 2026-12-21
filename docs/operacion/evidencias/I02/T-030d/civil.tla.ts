let phase = "initial";
let pending = false;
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
export function toNoAppointment() {
  if (phase === "initial") {
    phase = "noAppointment";
  }
}
export function toDeleted() {
  if (phase === "initial") {
    phase = "deleted";
  }
}
export function toStale() {
  if (phase === "initial") {
    phase = "stale";
  }
}
export function toCompleted() {
  if (phase === "initial") {
    phase = "completed";
  }
}
export function toDenied() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function toRevoked() {
  if (phase === "initial") {
    phase = "revoked";
  }
}
export function toZone() {
  if (phase === "initial") {
    phase = "zone";
  }
}
export function toWrongDay() {
  if (phase === "initial") {
    phase = "wrongDay";
  }
}
export function toPast() {
  if (phase === "initial") {
    phase = "past";
  }
}
export function toLimit() {
  if (phase === "initial") {
    phase = "limit";
  }
}
export function toScheduled() {
  if (phase === "initial") {
    phase = "scheduled";
    pending = true;
  }
}
export function toList() {
  if (phase === "scheduled") {
    phase = "list";
  }
}
export function toRepeat() {
  if (phase === "scheduled") {
    phase = "repeat";
  }
}
export function toLost() {
  if (phase === "scheduled") {
    phase = "lost";
  }
}
export function toAttempted() {
  if (phase === "scheduled") {
    phase = "attempted";
  }
}
export function toRanLate() {
  if (phase === "scheduled") {
    phase = "ranLate";
  }
}
export function toDue() {
  if (phase === "scheduled") {
    phase = "due";
  }
}
export function toSessionEnds() {
  if (phase === "scheduled") {
    phase = "sessionEnds";
  }
}
export function toChangedZone() {
  if (phase === "scheduled") {
    phase = "changedZone";
  }
}
export function toNoCredential() {
  if (phase === "scheduled") {
    phase = "noCredential";
  }
}
export function toCancelled() {
  if (phase === "scheduled") {
    phase = "cancelled";
    pending = false;
  }
}
export function toAgain() {
  if (phase === "cancelled") {
    phase = "again";
  }
}
export function toBlocked() {
  if (phase === "cancelled") {
    phase = "blocked";
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "scheduled" || pending) &&
  (phase !== "cancelled" || !pending) &&
  (phase !== "due" || pending);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachNoAppointment = () => phase !== "noAppointment";
/** @invariant */
export const reachDeleted = () => phase !== "deleted";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachCompleted = () => phase !== "completed";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachZone = () => phase !== "zone";
/** @invariant */
export const reachWrongDay = () => phase !== "wrongDay";
/** @invariant */
export const reachPast = () => phase !== "past";
/** @invariant */
export const reachLimit = () => phase !== "limit";
/** @invariant */
export const reachScheduled = () => phase !== "scheduled";
/** @invariant */
export const reachList = () => phase !== "list";
/** @invariant */
export const reachRepeat = () => phase !== "repeat";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachAttempted = () => phase !== "attempted";
/** @invariant */
export const reachRanLate = () => phase !== "ranLate";
/** @invariant */
export const reachDue = () => phase !== "due";
/** @invariant */
export const reachSessionEnds = () => phase !== "sessionEnds";
/** @invariant */
export const reachChangedZone = () => phase !== "changedZone";
/** @invariant */
export const reachNoCredential = () => phase !== "noCredential";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachAgain = () => phase !== "again";
/** @invariant */
export const reachBlocked = () => phase !== "blocked";
