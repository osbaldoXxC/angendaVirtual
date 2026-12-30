let phase = "initial";
let opened = false;
let original = true;
export function deny() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function open() {
  if (phase === "initial") {
    phase = "opened";
    opened = true;
  }
}
export function bad() {
  if (phase === "opened") {
    phase = "invalid";
  }
}
export function insert() {
  if (phase === "opened") {
    phase = "stored";
  }
}
export function load() {
  if (phase === "stored") {
    phase = "loaded";
  }
}
export function erase() {
  if (phase === "loaded") {
    phase = "erased";
  }
}
export function race() {
  if (phase === "stored") {
    phase = "conflict";
  }
}
export function replace() {
  if (phase === "stored") {
    phase = "replaced";
    original = false;
  }
}
export function lock() {
  if (phase === "stored") {
    phase = "locked";
    opened = false;
  }
}
export function late() {
  if (phase === "opened") {
    phase = "late";
    opened = false;
  }
}
export function close() {
  if (phase === "erased") {
    phase = "closed";
    opened = false;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "replaced" || !original) &&
  (phase !== "conflict" || original) &&
  (phase !== "locked" || !opened);
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachReplaced = () => phase !== "replaced";
/** @invariant */
export const reachLocked = () => phase !== "locked";
/** @invariant */
export const reachLate = () => phase !== "late";
/** @invariant */
export const reachClosed = () => phase !== "closed";
