let phase = "initial";
let owner = false;
let rows = 0;
export function load() {
  if (phase === "initial") {
    phase = "waiting";
  }
}
export function fail() {
  if (phase === "waiting") {
    phase = "error";
  }
}
export function deny() {
  if (phase === "waiting") {
    phase = "expired";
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
export function choose() {
  if (phase === "paged") {
    phase = "loading";
    owner = true;
  }
}
export function bad() {
  if (phase === "loading") {
    phase = "bad";
  }
}
export function expired() {
  if (phase === "loading") {
    phase = "denied";
  }
}
export function received() {
  if (phase === "loading") {
    phase = "shown";
    rows = 1;
  }
}
export function older() {
  if (phase === "shown") {
    phase = "older";
    rows = 2;
  }
}
export function select() {
  if (phase === "older") {
    phase = "selected";
  }
}
export function change() {
  if (phase === "older") {
    phase = "cleared";
    rows = 0;
    owner = false;
  }
}
/** @invariant */
export const consistent = () =>
  (rows === 0 || owner) &&
  (phase !== "cleared" || !owner) &&
  (phase !== "selected" || rows === 2);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachBad = () => phase !== "bad";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachSelected = () => phase !== "selected";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
