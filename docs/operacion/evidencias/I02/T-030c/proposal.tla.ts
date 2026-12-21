let phase = "initial";
let complete = false;
let visible = false;
export function receivePair() {
  if (phase === "initial") {
    complete = true;
    phase = "received";
  }
}
export function receiveMalformed() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function show() {
  if (phase === "received" && complete) {
    phase = "shown";
    visible = true;
  }
}
export function omit() {
  if (phase === "invalid") {
    phase = "hidden";
  }
}
/** @invariant */
export const consistent = () =>
  (!visible || complete) && (phase !== "hidden" || !visible);
/** @invariant */
export const reachShown = () => phase !== "shown";
/** @invariant */
export const reachHidden = () => phase !== "hidden";
