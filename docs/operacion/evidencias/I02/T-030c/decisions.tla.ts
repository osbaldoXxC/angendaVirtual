let phase = "initial";
let confirmed = false;
let attempts = 0;
let changed = false;
export function ask() {
  if (phase === "initial") {
    phase = "prompt";
  }
}
export function back() {
  if (phase === "prompt") {
    phase = "aborted";
  }
}
export function missingKey() {
  if (phase === "prompt") {
    phase = "unavailable";
  }
}
export function confirm() {
  if (phase === "prompt") {
    phase = "sending";
    confirmed = true;
    attempts = 1;
  }
}
export function accepted() {
  if (phase === "sending") {
    phase = "saved";
    changed = true;
  }
}
export function refusal() {
  if (phase === "sending") {
    phase = "refused";
  }
}
export function unauthorized() {
  if (phase === "sending") {
    phase = "expired";
  }
}
export function uncertain() {
  if (phase === "sending") {
    phase = "retryable";
  }
}
export function retry() {
  if (phase === "retryable") {
    phase = "resent";
    attempts = 2;
  }
}
export function success() {
  if (phase === "resent") {
    phase = "resolved";
    changed = true;
  }
}
/** @invariant */
export const consistent = () =>
  (attempts === 0 || confirmed) &&
  (!changed || confirmed) &&
  (phase !== "resolved" || attempts === 2) &&
  (phase !== "aborted" || attempts === 0);
/** @invariant */
export const reachAborted = () => phase !== "aborted";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
