let phase = "initial";
let rows = 0;
let attempts = 0;
export function lookup() {
  if (phase === "initial") {
    phase = "loading";
  }
}
export function invalid() {
  if (phase === "loading") {
    phase = "error";
  }
}
export function expired() {
  if (phase === "loading") {
    phase = "expired";
  }
}
export function none() {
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
export function ownerChange() {
  if (phase === "ready") {
    phase = "cleared";
    rows = 0;
  }
}
export function more() {
  if (phase === "ready") {
    phase = "paged";
    rows = 2;
  }
}
export function ask() {
  if (phase === "paged") {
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
    phase = "sent";
    attempts = 1;
  }
}
export function unavailable() {
  if (phase === "sent") {
    phase = "gone";
  }
}
export function deny() {
  if (phase === "sent") {
    phase = "denied";
  }
}
export function uncertain() {
  if (phase === "sent") {
    phase = "unknown";
  }
}
export function retry() {
  if (phase === "unknown") {
    phase = "retried";
    attempts = 2;
  }
}
export function done() {
  if (phase === "retried") {
    phase = "cancelled";
    rows = 1;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "cleared" || rows === 0) &&
  (phase !== "cancelled" || (rows === 1 && attempts === 2)) &&
  (phase !== "back" || attempts === 0);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
/** @invariant */
export const reachPaged = () => phase !== "paged";
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachGone = () => phase !== "gone";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
