let phase = "initial";
let complete = false;
let attempts = 0;
export function fetchFirst() {
  if (phase === "initial") {
    phase = "waiting";
  }
}
export function bad() {
  if (phase === "waiting") {
    phase = "badPage";
  }
}
export function expired() {
  if (phase === "waiting") {
    phase = "expired";
  }
}
export function first() {
  if (phase === "waiting") {
    phase = "partial";
  }
}
export function inconsistent() {
  if (phase === "partial") {
    phase = "discarded";
  }
}
export function last() {
  if (phase === "partial") {
    phase = "ready";
    complete = true;
  }
}
export function edit() {
  if (phase === "ready") {
    phase = "edited";
  }
}
export function invalid() {
  if (phase === "edited") {
    phase = "invalid";
  }
}
export function review() {
  if (phase === "edited") {
    phase = "prompt";
  }
}
export function back() {
  if (phase === "prompt") {
    phase = "aborted";
  }
}
export function confirm() {
  if (phase === "prompt") {
    phase = "sending";
    attempts = 1;
  }
}
export function scheduled() {
  if (phase === "sending") {
    phase = "created";
  }
}
export function refusal() {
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
    attempts = 2;
  }
}
/** @invariant */
export const consistent = () =>
  (attempts === 0 || complete) &&
  (phase !== "resolved" || attempts === 2) &&
  (phase !== "aborted" || attempts === 0);
/** @invariant */
export const reachBadPage = () => phase !== "badPage";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachDiscarded = () => phase !== "discarded";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachAborted = () => phase !== "aborted";
/** @invariant */
export const reachCreated = () => phase !== "created";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
