let phase = "initial";
let visible = false;
let active = false;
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
export function choose() {
  if (phase === "paged") {
    phase = "loading";
    active = true;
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
export function history() {
  if (phase === "loading") {
    phase = "shown";
    visible = true;
  }
}
export function older() {
  if (phase === "shown") {
    phase = "older";
  }
}
export function change() {
  if (phase === "older") {
    phase = "cleared";
    visible = false;
    active = false;
  }
}
export function manual() {
  if (phase === "cleared") {
    phase = "manual";
    active = true;
    visible = true;
  }
}
/** @invariant */
export const consistent = () =>
  (!visible || active) && (phase !== "cleared" || !active);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachBad = () => phase !== "bad";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachManual = () => phase !== "manual";
