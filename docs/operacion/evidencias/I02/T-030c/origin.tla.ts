let phase = "initial";
let active = false;
export function bind() {
  if (phase === "initial") {
    phase = "bound";
  }
}
export function badOrigin() {
  if (phase === "bound") {
    phase = "invalid";
  }
}
export function inspect() {
  if (phase === "bound") {
    phase = "checking";
    active = true;
  }
}
export function mismatch() {
  if (phase === "checking") {
    phase = "mismatch";
    active = false;
  }
}
export function read() {
  if (phase === "checking") {
    phase = "reading";
  }
}
export function bad() {
  if (phase === "reading") {
    phase = "denied";
  }
}
export function recheck() {
  if (phase === "reading") {
    phase = "confirming";
  }
}
export function replace() {
  if (phase === "confirming") {
    phase = "replaced";
    active = false;
  }
}
export function same() {
  if (phase === "confirming") {
    phase = "trusted";
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "trusted" || active) && (phase !== "replaced" || !active);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachMismatch = () => phase !== "mismatch";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachReplaced = () => phase !== "replaced";
/** @invariant */
export const reachTrusted = () => phase !== "trusted";
