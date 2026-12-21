let phase = "initial";
let trusted = false;
export function open() {
  if (phase === "initial") {
    phase = "open";
  }
}
export function invalid() {
  if (phase === "open") {
    phase = "invalid";
  }
}
export function begin() {
  if (phase === "open") {
    phase = "validating";
  }
}
export function refuse() {
  if (phase === "validating") {
    phase = "refused";
  }
}
export function interrupt() {
  if (phase === "validating") {
    phase = "interrupted";
  }
}
export function accept() {
  if (phase === "validating") {
    phase = "anchored";
    trusted = true;
  }
}
export function elapse() {
  if (phase === "anchored") {
    phase = "measured";
  }
}
export function breakContinuity() {
  if (phase === "anchored") {
    phase = "lost";
    trusted = false;
  }
}
export function clear() {
  if (phase === "anchored") {
    phase = "cleared";
    trusted = false;
  }
}
/** @invariant */
export const consistent = () =>
  trusted === (phase === "anchored" || phase === "measured");
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachInterrupted = () => phase !== "interrupted";
/** @invariant */
export const reachMeasured = () => phase !== "measured";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
