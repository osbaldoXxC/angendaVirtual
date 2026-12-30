let phase = "initial";
let rows = 0;
let attempts = 0;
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
    phase = "expired";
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
export function switchOwner() {
  if (phase === "paged") {
    phase = "cleared";
    rows = 0;
  }
}
export function choose() {
  if (phase === "paged") {
    phase = "draft";
  }
}
export function back() {
  if (phase === "draft") {
    phase = "back";
  }
}
export function invalid() {
  if (phase === "draft") {
    phase = "invalid";
  }
}
export function confirm() {
  if (phase === "draft") {
    phase = "saving";
    attempts = 1;
  }
}
export function denied() {
  if (phase === "saving") {
    phase = "denied";
  }
}
export function conflict() {
  if (phase === "saving") {
    phase = "conflict";
  }
}
export function saved() {
  if (phase === "saving") {
    phase = "saved";
    rows = 0;
  }
}
export function uncertain() {
  if (phase === "saving") {
    phase = "retryable";
  }
}
export function retry() {
  if (phase === "retryable") {
    phase = "resolved";
    rows = 0;
    attempts = 2;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "cleared" || rows === 0) &&
  (phase !== "resolved" || (rows === 0 && attempts === 2)) &&
  (phase !== "back" || attempts === 0);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
