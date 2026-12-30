let phase = "initial";
let rows = 0;
let pending = false;
export function enter() {
  if (phase === "initial") {
    phase = "form";
  }
}
export function invalid() {
  if (phase === "form") {
    phase = "invalid";
  }
}
export function load() {
  if (phase === "form") {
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
    rows = 1;
  }
}
export function stale() {
  if (phase === "ready") {
    phase = "stale";
    rows = 0;
  }
}
export function more() {
  if (phase === "ready") {
    phase = "paged";
    rows = 2;
  }
}
export function noKey() {
  if (phase === "ready") {
    phase = "noKey";
  }
}
export function choose() {
  if (phase === "ready") {
    phase = "prompt";
    pending = true;
  }
}
export function back() {
  if (phase === "prompt") {
    phase = "back";
    pending = false;
  }
}
export function confirm() {
  if (phase === "prompt") {
    phase = "sending";
  }
}
export function deny() {
  if (phase === "sending") {
    phase = "denied";
    rows = 0;
  }
}
export function conflict() {
  if (phase === "sending") {
    phase = "conflict";
    rows = 0;
    pending = false;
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
    rows = 0;
    pending = false;
  }
}
export function success() {
  if (phase === "sending") {
    phase = "done";
    rows = 0;
    pending = false;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "stale" || rows === 0) &&
  (phase !== "retryable" || pending) &&
  (phase !== "done" || !pending);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachPaged = () => phase !== "paged";
/** @invariant */
export const reachNoKey = () => phase !== "noKey";
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
/** @invariant */
export const reachDone = () => phase !== "done";
