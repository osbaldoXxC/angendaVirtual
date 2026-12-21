let phase = "initial";
let attempts = 0;
let safe = false;
export function enter() {
  if (phase === "initial") {
    phase = "draft";
  }
}
export function rejectInput() {
  if (phase === "draft") {
    phase = "invalid";
  }
}
export function prepare() {
  if (phase === "draft") {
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
    attempts = 1;
  }
}
export function expired() {
  if (phase === "sending") {
    phase = "expired";
  }
}
export function refused() {
  if (phase === "sending") {
    phase = "refused";
  }
}
export function success() {
  if (phase === "sending") {
    phase = "saved";
  }
}
export function clear() {
  if (phase === "saved") {
    phase = "cleared";
  }
}
export function unsafe() {
  if (phase === "sending") {
    phase = "locked";
  }
}
export function uncertain() {
  if (phase === "sending") {
    phase = "retryable";
    safe = true;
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
  (attempts < 2 || safe) &&
  (phase !== "locked" || !safe) &&
  (phase !== "back" || attempts === 0);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
/** @invariant */
export const reachLocked = () => phase !== "locked";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
