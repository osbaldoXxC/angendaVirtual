let phase = "initial";
let marked = false;
let removed = false;
export function invalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function register() {
  if (phase === "initial") {
    phase = "registered";
  }
}
export function provision() {
  if (phase === "registered") {
    phase = "prepared";
  }
}
export function bad() {
  if (phase === "registered") {
    phase = "failed";
  }
}
export function resume() {
  if (phase === "prepared") {
    phase = "idle";
  }
}
export function purge() {
  if (phase === "prepared") {
    phase = "marked";
    marked = true;
  }
}
export function blocked() {
  if (phase === "marked") {
    phase = "pending";
  }
}
export function confirm() {
  if (phase === "marked") {
    phase = "complete";
    marked = false;
    removed = true;
  }
}
export function retry() {
  if (phase === "pending") {
    phase = "clean";
    marked = false;
    removed = true;
  }
}
/** @invariant */
export const consistent = () =>
  (!removed || !marked) && (phase !== "pending" || marked);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachIdle = () => phase !== "idle";
/** @invariant */
export const reachComplete = () => phase !== "complete";
/** @invariant */
export const reachClean = () => phase !== "clean";
