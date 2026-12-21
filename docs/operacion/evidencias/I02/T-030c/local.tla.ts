let phase = "initial";
let unlocked = false;
let pending = false;
export function offline() {
  if (phase === "initial") {
    phase = "offered";
  }
}
export function deny() {
  if (phase === "offered") {
    phase = "locked";
  }
}
export function open() {
  if (phase === "offered") {
    phase = "open";
    unlocked = true;
  }
}
export function expiry() {
  if (phase === "open") {
    phase = "expired";
    unlocked = false;
  }
}
export function select() {
  if (phase === "open") {
    phase = "editing";
  }
}
export function cancel() {
  if (phase === "editing") {
    phase = "cancelled";
  }
}
export function invalid() {
  if (phase === "editing") {
    phase = "invalid";
  }
}
export function fill() {
  if (phase === "editing") {
    phase = "ready";
  }
}
export function failed() {
  if (phase === "ready") {
    phase = "failed";
  }
}
export function save() {
  if (phase === "ready") {
    phase = "queued";
    pending = true;
  }
}
export function leave() {
  if (phase === "queued") {
    phase = "hidden";
    unlocked = false;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "editing" || unlocked) &&
  (phase !== "hidden" || (!unlocked && pending));
/** @invariant */
export const reachLocked = () => phase !== "locked";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachHidden = () => phase !== "hidden";
