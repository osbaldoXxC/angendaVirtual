let phase = "initial";
let rows = 0;
let locked = false;
export function load() {
  if (phase === "initial") {
    phase = "loading";
  }
}
export function fail() {
  if (phase === "loading") {
    phase = "error";
  }
}
export function deny() {
  if (phase === "loading") {
    phase = "denied";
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
    rows = 1;
  }
}
export function more() {
  if (phase === "ready") {
    phase = "paged";
    rows = 2;
  }
}
export function select() {
  if (phase === "ready") {
    phase = "draft";
  }
}
export function abandon() {
  if (phase === "draft") {
    phase = "aborted";
  }
}
export function reject() {
  if (phase === "draft") {
    phase = "invalid";
  }
}
export function review() {
  if (phase === "draft") {
    phase = "prompt";
    rows = 0;
    locked = true;
  }
}
export function back() {
  if (phase === "prompt") {
    phase = "back";
    locked = false;
  }
}
export function send() {
  if (phase === "prompt") {
    phase = "sending";
  }
}
export function accepted() {
  if (phase === "sending") {
    phase = "saved";
    locked = false;
  }
}
export function refuse() {
  if (phase === "sending") {
    phase = "refused";
    locked = false;
  }
}
export function expired() {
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
    phase = "resolved";
    locked = false;
  }
}
/** @invariant */
export const consistent = () =>
  (!locked || rows === 0) &&
  (phase !== "retryable" || locked) &&
  (phase !== "saved" || !locked);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachPaged = () => phase !== "paged";
/** @invariant */
export const reachAborted = () => phase !== "aborted";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
