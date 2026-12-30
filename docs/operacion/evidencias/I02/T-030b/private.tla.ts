let phase = "initial";
let cached = false;
export function rejectConfig() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function rejectScope() {
  if (phase === "initial") {
    phase = "rejected";
  }
}
export function invalidResponse() {
  if (phase === "initial") {
    phase = "malformed";
  }
}
export function deny() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function retrieve() {
  if (phase === "initial") {
    phase = "loaded";
    cached = true;
  }
}
export function revalidate() {
  if (phase === "loaded") {
    phase = "current";
  }
}
export function clear() {
  if (phase === "current") {
    phase = "cleared";
    cached = false;
  }
}
export function reload() {
  if (phase === "cleared") {
    phase = "fresh";
    cached = true;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "cleared" || !cached) && (phase !== "current" || cached);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachMalformed = () => phase !== "malformed";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachFresh = () => phase !== "fresh";
