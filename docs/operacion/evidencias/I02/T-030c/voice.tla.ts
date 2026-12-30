let phase = "initial";
let active = false;
let reviewed = false;
export function empty() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function start() {
  if (phase === "initial") {
    phase = "checking";
    active = true;
  }
}
export function refuse() {
  if (phase === "checking") {
    phase = "lost";
    active = false;
  }
}
export function run() {
  if (phase === "checking") {
    phase = "running";
  }
}
export function busy() {
  if (phase === "running") {
    phase = "occupied";
  }
}
export function cancel() {
  if (phase === "occupied") {
    phase = "cancelled";
    active = false;
  }
}
export function failed() {
  if (phase === "running") {
    phase = "failed";
    active = false;
  }
}
export function finish() {
  if (phase === "running") {
    phase = "rechecking";
  }
}
export function changed() {
  if (phase === "rechecking") {
    phase = "changed";
    active = false;
  }
}
export function review() {
  if (phase === "rechecking") {
    phase = "reviewing";
    reviewed = true;
  }
}
export function release() {
  if (phase === "reviewing") {
    phase = "released";
    active = false;
    reviewed = false;
  }
}
export function replace() {
  if (phase === "reviewing") {
    phase = "replaced";
    reviewed = false;
  }
}
/** @invariant */
export const consistent = () =>
  (!reviewed || active) && (phase !== "cancelled" || !active);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachChanged = () => phase !== "changed";
/** @invariant */
export const reachReleased = () => phase !== "released";
/** @invariant */
export const reachReplaced = () => phase !== "replaced";
