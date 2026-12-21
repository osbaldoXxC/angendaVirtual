let phase = "initial";
let selected = false;
let loaded = false;
export function load() {
  if (phase === "initial") {
    phase = "waiting";
  }
}
export function bad() {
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
    loaded = true;
  }
}
export function first() {
  if (phase === "waiting") {
    phase = "ready";
    loaded = true;
  }
}
export function nextPage() {
  if (phase === "ready") {
    phase = "paged";
  }
}
export function choose() {
  if (phase === "paged") {
    phase = "selected";
    selected = true;
  }
}
export function clear() {
  if (phase === "selected") {
    phase = "cleared";
    selected = false;
  }
}
/** @invariant */
export const consistent = () =>
  (!selected || loaded) && (phase !== "cleared" || !selected);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
