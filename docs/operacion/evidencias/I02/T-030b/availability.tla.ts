let phase = "initial";
let visible = false;
let complete = false;
export function setBounds() {
  if (phase === "initial") {
    phase = "range";
  }
}
export function reject() {
  if (phase === "range") {
    phase = "invalid";
  }
}
export function submit() {
  if (phase === "range") {
    phase = "loading";
  }
}
export function failed() {
  if (phase === "loading") {
    phase = "error";
  }
}
export function denied() {
  if (phase === "loading") {
    phase = "denied";
  }
}
export function partial() {
  if (phase === "loading") {
    phase = "partial";
    visible = true;
  }
}
export function clear() {
  if (phase === "partial") {
    phase = "cleared";
    visible = false;
  }
}
export function busy() {
  if (phase === "loading") {
    phase = "busy";
    visible = true;
    complete = true;
  }
}
export function empty() {
  if (phase === "loading") {
    phase = "empty";
    complete = true;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "partial" || !complete) &&
  (phase !== "cleared" || !visible) &&
  (phase !== "busy" || complete);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
/** @invariant */
export const reachBusy = () => phase !== "busy";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
