let phase = "initial";
let version = 2;
let pending = false;
export function open() {
  if (phase === "initial") {
    phase = "opening";
  }
}
export function bad() {
  if (phase === "opening") {
    phase = "failed";
  }
}
export function expired() {
  if (phase === "opening") {
    phase = "expired";
  }
}
export function edit() {
  if (phase === "opening") {
    phase = "draft";
  }
}
export function invalid() {
  if (phase === "draft") {
    phase = "invalid";
  }
}
export function submit() {
  if (phase === "draft") {
    phase = "sending";
    pending = true;
  }
}
export function saved() {
  if (phase === "sending") {
    phase = "saved";
    pending = false;
    version = 3;
  }
}
export function rejected() {
  if (phase === "sending") {
    phase = "refused";
    pending = false;
  }
}
export function unauthorized() {
  if (phase === "sending") {
    phase = "denied";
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
    pending = false;
    version = 3;
  }
}
/** @invariant */
export const consistent = () =>
  (version === 2 || !pending) &&
  (phase !== "retryable" || pending) &&
  (phase !== "refused" || version === 2);
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
