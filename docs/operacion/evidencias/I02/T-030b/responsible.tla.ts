let phase = "initial";
let selected = false;
let sent = false;
export function lookup() {
  if (phase === "initial") {
    phase = "loading";
  }
}
export function error() {
  if (phase === "loading") {
    phase = "error";
  }
}
export function expired() {
  if (phase === "loading") {
    phase = "expired";
  }
}
export function empty() {
  if (phase === "loading") {
    phase = "empty";
  }
}
export function first() {
  if (phase === "loading") {
    phase = "ready";
  }
}
export function more() {
  if (phase === "ready") {
    phase = "paged";
  }
}
export function pick() {
  if (phase === "paged") {
    phase = "chosen";
    selected = true;
  }
}
export function self() {
  if (phase === "initial") {
    phase = "identity";
  }
}
export function failed() {
  if (phase === "identity") {
    phase = "failed";
  }
}
export function denied() {
  if (phase === "identity") {
    phase = "denied";
  }
}
export function identify() {
  if (phase === "identity") {
    phase = "self";
    selected = true;
  }
}
export function cancel() {
  if (phase === "self") {
    phase = "cancelled";
  }
}
export function manual() {
  if (phase === "initial") {
    phase = "manual";
  }
}
export function invalid() {
  if (phase === "manual") {
    phase = "invalid";
  }
}
export function review() {
  if (phase === "chosen") {
    phase = "prompt";
  }
}
export function back() {
  if (phase === "prompt") {
    phase = "back";
  }
}
export function confirm() {
  if (phase === "prompt") {
    phase = "sending";
    sent = true;
  }
}
export function unauthorized() {
  if (phase === "sending") {
    phase = "unauthorized";
  }
}
export function refused() {
  if (phase === "sending") {
    phase = "refused";
  }
}
export function uncertain() {
  if (phase === "sending") {
    phase = "retryable";
  }
}
export function retry() {
  if (phase === "retryable") {
    phase = "resolved";
  }
}
export function saved() {
  if (phase === "sending") {
    phase = "saved";
  }
}
/** @invariant */
export const consistent = () =>
  (!sent || selected) &&
  (phase !== "back" || !sent) &&
  (phase !== "cancelled" || !sent);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachUnauthorized = () => phase !== "unauthorized";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
/** @invariant */
export const reachSaved = () => phase !== "saved";
