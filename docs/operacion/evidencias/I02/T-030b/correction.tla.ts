let phase = "initial";
let revision = 0;
let writes = 0;
export function prepare() {
  if (phase === "initial") {
    phase = "loading";
  }
}
export function fail() {
  if (phase === "loading") {
    phase = "error";
  }
}
export function expired() {
  if (phase === "loading") {
    phase = "expired";
  }
}
export function loaded() {
  if (phase === "loading") {
    phase = "ready";
    revision = 2;
  }
}
export function edit() {
  if (phase === "ready") {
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
    writes = 1;
  }
}
export function saved() {
  if (phase === "sending") {
    phase = "saved";
  }
}
export function deny() {
  if (phase === "sending") {
    phase = "denied";
  }
}
export function stale() {
  if (phase === "sending") {
    phase = "stale";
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
    writes = 2;
  }
}
/** @invariant */
export const consistent = () =>
  (writes === 0 || revision === 2) &&
  (phase !== "resolved" || writes === 2) &&
  (phase !== "invalid" || writes === 0);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
