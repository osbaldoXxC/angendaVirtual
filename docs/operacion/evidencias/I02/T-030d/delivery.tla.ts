let phase = "initial";
let consent = false;
let attempt = false;
let ticket = false;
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
export function toRevoked() {
  if (phase === "initial") {
    phase = "revoked";
  }
}
export function toDenied() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function toExisting() {
  if (phase === "initial") {
    phase = "existing";
  }
}
export function toRegistered() {
  if (phase === "initial") {
    phase = "registered";
    consent = true;
  }
}
export function toReplayed() {
  if (phase === "registered") {
    phase = "replayed";
  }
}
export function toKeyConflict() {
  if (phase === "registered") {
    phase = "keyConflict";
  }
}
export function toRevoke() {
  if (phase === "registered") {
    phase = "revoke";
  }
}
export function toInactive() {
  if (phase === "registered") {
    phase = "inactive";
  }
}
export function toDisabled() {
  if (phase === "registered") {
    phase = "disabled";
  }
}
export function toAmbiguous() {
  if (phase === "registered") {
    phase = "ambiguous";
  }
}
export function toSilent() {
  if (phase === "registered") {
    phase = "silent";
  }
}
export function toAborted() {
  if (phase === "registered") {
    phase = "aborted";
  }
}
export function toStale() {
  if (phase === "registered") {
    phase = "stale";
  }
}
export function toDuplicate() {
  if (phase === "registered") {
    phase = "duplicate";
  }
}
export function toLost() {
  if (phase === "registered") {
    phase = "lost";
  }
}
export function toDeviceChanged() {
  if (phase === "registered") {
    phase = "deviceChanged";
  }
}
export function toAccepted() {
  if (phase === "registered") {
    phase = "accepted";
    attempt = true;
  }
}
export function toRejected() {
  if (phase === "registered") {
    phase = "rejected";
    attempt = true;
  }
}
export function toUncertain() {
  if (phase === "registered") {
    phase = "uncertain";
    attempt = true;
  }
}
export function toThrown() {
  if (phase === "registered") {
    phase = "thrown";
    attempt = true;
  }
}
export function toReceipt() {
  if (phase === "accepted") {
    phase = "receipt";
    ticket = true;
  }
}
export function toPending() {
  if (phase === "accepted") {
    phase = "pending";
    ticket = true;
  }
}
export function toReceiptFailure() {
  if (phase === "accepted") {
    phase = "receiptFailure";
    ticket = true;
  }
}
export function toChangedTicket() {
  if (phase === "accepted") {
    phase = "changedTicket";
    ticket = true;
  }
}
export function toFinal() {
  if (phase === "accepted") {
    phase = "final";
    ticket = true;
  }
}
/** @invariant */
export const consistent = () =>
  (!attempt || consent) &&
  (!ticket || attempt) &&
  (phase !== "silent" || !attempt);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachExisting = () => phase !== "existing";
/** @invariant */
export const reachRegistered = () => phase !== "registered";
/** @invariant */
export const reachReplayed = () => phase !== "replayed";
/** @invariant */
export const reachKeyConflict = () => phase !== "keyConflict";
/** @invariant */
export const reachRevoke = () => phase !== "revoke";
/** @invariant */
export const reachInactive = () => phase !== "inactive";
/** @invariant */
export const reachDisabled = () => phase !== "disabled";
/** @invariant */
export const reachAmbiguous = () => phase !== "ambiguous";
/** @invariant */
export const reachSilent = () => phase !== "silent";
/** @invariant */
export const reachAborted = () => phase !== "aborted";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachDuplicate = () => phase !== "duplicate";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachDeviceChanged = () => phase !== "deviceChanged";
/** @invariant */
export const reachAccepted = () => phase !== "accepted";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachUncertain = () => phase !== "uncertain";
/** @invariant */
export const reachThrown = () => phase !== "thrown";
/** @invariant */
export const reachReceipt = () => phase !== "receipt";
/** @invariant */
export const reachPending = () => phase !== "pending";
/** @invariant */
export const reachReceiptFailure = () => phase !== "receiptFailure";
/** @invariant */
export const reachChangedTicket = () => phase !== "changedTicket";
/** @invariant */
export const reachFinal = () => phase !== "final";
