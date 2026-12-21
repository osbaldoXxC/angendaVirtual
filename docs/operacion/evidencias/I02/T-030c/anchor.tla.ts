let phase = "initial";
let trusted = false;
export function reject() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function capture() {
  if (phase === "initial") {
    phase = "saved";
    trusted = true;
  }
}
export function background() {
  if (phase === "saved") {
    phase = "locked";
    trusted = false;
  }
}
export function unreadable() {
  if (phase === "locked") {
    phase = "failed";
  }
}
export function restore() {
  if (phase === "locked") {
    phase = "restored";
    trusted = true;
  }
}
export function regress() {
  if (phase === "restored") {
    phase = "lost";
    trusted = false;
  }
}
export function remove() {
  if (phase === "restored") {
    phase = "removed";
    trusted = false;
  }
}
/** @invariant */
export const consistent = () =>
  trusted === (phase === "saved" || phase === "restored");
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
