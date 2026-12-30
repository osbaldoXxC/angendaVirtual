let phase = "initial";
let marked = false;
let ready = false;
export function initialize() {
  if (phase === "initial") {
    phase = "empty";
  }
}
export function register() {
  if (phase === "empty") {
    phase = "registered";
  }
}
export function bad() {
  if (phase === "registered") {
    phase = "invalid";
  }
}
export function begin() {
  if (phase === "registered") {
    phase = "initializing";
  }
}
export function block() {
  if (phase === "initializing") {
    phase = "blocked";
    marked = true;
  }
}
export function finish() {
  if (phase === "initializing") {
    phase = "ready";
    ready = true;
  }
}
export function mark() {
  if (phase === "ready") {
    phase = "pending";
    marked = true;
    ready = false;
  }
}
export function cleanup() {
  if (phase === "pending") {
    phase = "cleared";
    marked = false;
  }
}
export function remove() {
  if (phase === "cleared") {
    phase = "absent";
  }
}
export function recover() {
  if (phase === "initial") {
    phase = "unknown";
  }
}
export function reject() {
  if (phase === "initial") {
    phase = "rejected";
  }
}
/** @invariant */
export const consistent = () =>
  (!marked || !ready) && (phase !== "absent" || !marked);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachBlocked = () => phase !== "blocked";
/** @invariant */
export const reachAbsent = () => phase !== "absent";
/** @invariant */
export const reachUnknown = () => phase !== "unknown";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
