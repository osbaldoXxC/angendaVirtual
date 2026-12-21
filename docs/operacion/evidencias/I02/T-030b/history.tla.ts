let phase = "initial";
let rows = 0;
let more = false;
export function lookup() {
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
export function empty() {
  if (phase === "loading") {
    phase = "empty";
  }
}
export function single() {
  if (phase === "loading") {
    phase = "single";
    rows = 1;
  }
}
export function first() {
  if (phase === "loading") {
    phase = "ready";
    rows = 1;
    more = true;
  }
}
export function moreRows() {
  if (phase === "ready") {
    phase = "paging";
  }
}
export function nextPage() {
  if (phase === "paging") {
    phase = "paged";
    more = false;
    rows = 2;
  }
}
export function reload() {
  if (phase === "paged") {
    phase = "cleared";
    rows = 0;
  }
}
/** @invariant */
export const consistent = () =>
  (!more || rows === 1) &&
  (phase !== "cleared" || rows === 0) &&
  (phase !== "expired" || !more);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachSingle = () => phase !== "single";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
