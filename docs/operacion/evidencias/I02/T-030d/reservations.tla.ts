let phase = "initial";
let live = false;
let attempted = false;
export function toBadId() {
  if (phase === "initial") {
    phase = "badId";
  }
}
export function toBadTime() {
  if (phase === "initial") {
    phase = "badTime";
  }
}
export function toMissing() {
  if (phase === "initial") {
    phase = "missing";
  }
}
export function toNoSession() {
  if (phase === "initial") {
    phase = "noSession";
  }
}
export function toNoCalendar() {
  if (phase === "initial") {
    phase = "noCalendar";
  }
}
export function toNoAppointment() {
  if (phase === "initial") {
    phase = "noAppointment";
  }
}
export function toAbsentReminder() {
  if (phase === "initial") {
    phase = "absentReminder";
  }
}
export function toAbsentOutbox() {
  if (phase === "initial") {
    phase = "absentOutbox";
  }
}
export function toNoCredential() {
  if (phase === "initial") {
    phase = "noCredential";
  }
}
export function toRevoked() {
  if (phase === "initial") {
    phase = "revoked";
  }
}
export function toExpiredSession() {
  if (phase === "initial") {
    phase = "expiredSession";
  }
}
export function toUnverified() {
  if (phase === "initial") {
    phase = "unverified";
  }
}
export function toUnconfirmed() {
  if (phase === "initial") {
    phase = "unconfirmed";
  }
}
export function toCancelled() {
  if (phase === "initial") {
    phase = "cancelled";
  }
}
export function toDelivered() {
  if (phase === "initial") {
    phase = "delivered";
  }
}
export function toDeleted() {
  if (phase === "initial") {
    phase = "deleted";
  }
}
export function toCompleted() {
  if (phase === "initial") {
    phase = "completed";
  }
}
export function toChanged() {
  if (phase === "initial") {
    phase = "changed";
  }
}
export function toTooLate() {
  if (phase === "initial") {
    phase = "tooLate";
  }
}
export function toOverlong() {
  if (phase === "initial") {
    phase = "overlong";
  }
}
export function toHeld() {
  if (phase === "initial") {
    phase = "held";
  }
}
export function toAttempted() {
  if (phase === "initial") {
    phase = "attempted";
  }
}
export function toDenied() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function toReserved() {
  if (phase === "initial") {
    phase = "reserved";
    live = true;
  }
}
export function toInternal() {
  if (phase === "reserved") {
    phase = "internal";
  }
}
export function toPush() {
  if (phase === "reserved") {
    phase = "push";
  }
}
export function toNoConsent() {
  if (phase === "reserved") {
    phase = "noConsent";
  }
}
export function toCorrupt() {
  if (phase === "reserved") {
    phase = "corrupt";
  }
}
export function toDifferentSession() {
  if (phase === "reserved") {
    phase = "differentSession";
  }
}
export function toElapsed() {
  if (phase === "reserved") {
    phase = "elapsed";
  }
}
export function toDelivery() {
  if (phase === "reserved") {
    phase = "delivery";
  }
}
export function toNoPreference() {
  if (phase === "reserved") {
    phase = "noPreference";
  }
}
export function toReceipt() {
  if (phase === "reserved") {
    phase = "receipt";
  }
}
export function toUncertain() {
  if (phase === "reserved") {
    phase = "uncertain";
    attempted = true;
  }
}
export function toEligible() {
  if (phase === "uncertain") {
    phase = "eligible";
  }
}
export function toNoGuarantee() {
  if (phase === "uncertain") {
    phase = "noGuarantee";
  }
}
export function toMismatch() {
  if (phase === "uncertain") {
    phase = "mismatch";
  }
}
export function toStale() {
  if (phase === "uncertain") {
    phase = "stale";
  }
}
export function toRejected() {
  if (phase === "uncertain") {
    phase = "rejected";
  }
}
/** @invariant */
export const consistent = () =>
  (!attempted || live) &&
  (phase !== "eligible" || attempted) &&
  (phase !== "reserved" || live);
/** @invariant */
export const reachBadId = () => phase !== "badId";
/** @invariant */
export const reachBadTime = () => phase !== "badTime";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachNoSession = () => phase !== "noSession";
/** @invariant */
export const reachNoCalendar = () => phase !== "noCalendar";
/** @invariant */
export const reachNoAppointment = () => phase !== "noAppointment";
/** @invariant */
export const reachAbsentReminder = () => phase !== "absentReminder";
/** @invariant */
export const reachAbsentOutbox = () => phase !== "absentOutbox";
/** @invariant */
export const reachNoCredential = () => phase !== "noCredential";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachExpiredSession = () => phase !== "expiredSession";
/** @invariant */
export const reachUnverified = () => phase !== "unverified";
/** @invariant */
export const reachUnconfirmed = () => phase !== "unconfirmed";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachDelivered = () => phase !== "delivered";
/** @invariant */
export const reachDeleted = () => phase !== "deleted";
/** @invariant */
export const reachCompleted = () => phase !== "completed";
/** @invariant */
export const reachChanged = () => phase !== "changed";
/** @invariant */
export const reachTooLate = () => phase !== "tooLate";
/** @invariant */
export const reachOverlong = () => phase !== "overlong";
/** @invariant */
export const reachHeld = () => phase !== "held";
/** @invariant */
export const reachAttempted = () => phase !== "attempted";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachReserved = () => phase !== "reserved";
/** @invariant */
export const reachInternal = () => phase !== "internal";
/** @invariant */
export const reachPush = () => phase !== "push";
/** @invariant */
export const reachNoConsent = () => phase !== "noConsent";
/** @invariant */
export const reachCorrupt = () => phase !== "corrupt";
/** @invariant */
export const reachDifferentSession = () => phase !== "differentSession";
/** @invariant */
export const reachElapsed = () => phase !== "elapsed";
/** @invariant */
export const reachDelivery = () => phase !== "delivery";
/** @invariant */
export const reachNoPreference = () => phase !== "noPreference";
/** @invariant */
export const reachReceipt = () => phase !== "receipt";
/** @invariant */
export const reachUncertain = () => phase !== "uncertain";
/** @invariant */
export const reachEligible = () => phase !== "eligible";
/** @invariant */
export const reachNoGuarantee = () => phase !== "noGuarantee";
/** @invariant */
export const reachMismatch = () => phase !== "mismatch";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
