let phase = "initial";
let selected = false;
let attempts = 0;
export function load() {
  if (phase === "initial") {
    phase = "waiting";
  }
}
export function failed() {
  if (phase === "waiting") {
    phase = "error";
  }
}
export function expired() {
  if (phase === "waiting") {
    phase = "expired";
  }
}
export function none() {
  if (phase === "waiting") {
    phase = "empty";
  }
}
export function first() {
  if (phase === "waiting") {
    phase = "ready";
  }
}
export function more() {
  if (phase === "ready") {
    phase = "paged";
  }
}
export function select() {
  if (phase === "paged") {
    phase = "prompt";
    selected = true;
  }
}
export function back() {
  if (phase === "prompt") {
    phase = "back";
    selected = false;
  }
}
export function noKey() {
  if (phase === "prompt") {
    phase = "noKey";
  }
}
export function confirm() {
  if (phase === "prompt") {
    phase = "sending";
    attempts = 1;
  }
}
export function denied() {
  if (phase === "sending") {
    phase = "denied";
  }
}
export function refusal() {
  if (phase === "sending") {
    phase = "conflict";
    selected = false;
  }
}
export function success() {
  if (phase === "sending") {
    phase = "saved";
    selected = false;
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
    selected = false;
    attempts = 2;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "retryable" || selected) &&
  (phase !== "resolved" || attempts === 2) &&
  (phase !== "back" || attempts === 0);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachNoKey = () => phase !== "noKey";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
