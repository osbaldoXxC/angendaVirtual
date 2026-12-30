let phase = "initial";
let consent = false;
let pending = false;
export function missing() {
  if (phase === "initial") {
    phase = "disabled";
  }
}
export function enable() {
  if (phase === "initial") {
    phase = "preparing";
  }
}
export function reject() {
  if (phase === "preparing") {
    phase = "denied";
  }
}
export function error() {
  if (phase === "preparing") {
    phase = "failed";
  }
}
export function recheck() {
  if (phase === "preparing") {
    phase = "lost";
  }
}
export function register() {
  if (phase === "preparing") {
    phase = "sending";
    consent = true;
    pending = true;
  }
}
export function away() {
  if (phase === "sending") {
    phase = "background";
    pending = false;
  }
}
export function registered() {
  if (phase === "sending") {
    phase = "done";
    pending = false;
  }
}
export function unauthorized() {
  if (phase === "sending") {
    phase = "expired";
    pending = false;
  }
}
export function refused() {
  if (phase === "sending") {
    phase = "rejected";
    pending = false;
  }
}
export function uncertain() {
  if (phase === "sending") {
    phase = "retrying";
  }
}
export function retry() {
  if (phase === "retrying") {
    phase = "confirmed";
    pending = false;
  }
}
export function revoke() {
  if (phase === "initial") {
    phase = "revoking";
  }
}
export function absent() {
  if (phase === "revoking") {
    phase = "absent";
  }
}
export function removed() {
  if (phase === "revoking") {
    phase = "removed";
  }
}
export function denied() {
  if (phase === "revoking") {
    phase = "closed";
  }
}
export function unknown() {
  if (phase === "revoking") {
    phase = "unconfirmed";
  }
}
/** @invariant */
export const consistent = () =>
  (!pending || consent) &&
  (phase !== "done" || (consent && !pending)) &&
  (phase !== "background" || !pending);
/** @invariant */
export const reachDisabled = () => phase !== "disabled";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachBackground = () => phase !== "background";
/** @invariant */
export const reachDone = () => phase !== "done";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachConfirmed = () => phase !== "confirmed";
/** @invariant */
export const reachAbsent = () => phase !== "absent";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
/** @invariant */
export const reachClosed = () => phase !== "closed";
/** @invariant */
export const reachUnconfirmed = () => phase !== "unconfirmed";
