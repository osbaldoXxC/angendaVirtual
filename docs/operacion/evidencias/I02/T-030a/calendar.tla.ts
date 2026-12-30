// Finite projection of the civil and timed hooks. One pending read per generation.
let phase = "initial";
let rows = 0;
let cursor = false;
let denied = false;

export function firstPage() {
  if (phase === "initial") {
    rows = 1;
    cursor = true;
    phase = "ready";
  }
}
export function more() {
  if (phase === "ready" && cursor) phase = "pending";
}
export function malformed() {
  if (phase === "pending") phase = "error";
}
export function retry() {
  if (phase === "error") phase = "retrying";
}
export function lastPage() {
  if (phase === "retrying") {
    rows = 2;
    cursor = false;
    phase = "complete";
  }
}
export function refresh() {
  if (phase === "pending") {
    rows = 0;
    cursor = false;
    phase = "reloading";
  }
}
export function lateUnauthorized() {
  if (phase === "reloading") phase = "discarded";
}
export function replacement() {
  if (phase === "discarded") {
    rows = 1;
    phase = "fresh";
  }
}
export function unauthorized() {
  if (phase === "initial") {
    denied = true;
    phase = "expired";
  }
}
export function unavailable() {
  if (phase === "initial") phase = "offline";
}
export function retryInitial() {
  if (phase === "offline") phase = "recovering";
}
export function emptyPage() {
  if (phase === "recovering") phase = "empty";
}

/** @invariant */
export const keepPage = () => !cursor || rows === 1;
/** @invariant */
export const activeSession = () => !denied || phase === "expired";

// Negated reachability probes. A witness for each target is expected.
/** @invariant */
export const pagination = () => phase !== "complete";
/** @invariant */
export const stale = () => phase !== "fresh";
/** @invariant */
export const unauthorizedRead = () => phase !== "expired";
/** @invariant */
export const recovery = () => phase !== "empty";
