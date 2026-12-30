let phase = "initial";
let reviewed = false;
let writes = 0;
export function draft() {
  if (phase === "initial") {
    phase = "draft";
  }
}
export function review() {
  if (phase === "draft") {
    phase = "prompt";
    reviewed = true;
  }
}
export function back() {
  if (phase === "prompt") {
    phase = "back";
    reviewed = false;
  }
}
export function invalid() {
  if (phase === "prompt") {
    phase = "invalid";
  }
}
export function confirm() {
  if (phase === "prompt") {
    phase = "sending";
    writes = 1;
  }
}
export function expired() {
  if (phase === "sending") {
    phase = "expired";
  }
}
export function conflict() {
  if (phase === "sending") {
    phase = "conflict";
  }
}
export function saved() {
  if (phase === "sending") {
    phase = "saved";
  }
}
export function uncertain() {
  if (phase === "sending") {
    phase = "retryable";
  }
}
export function retry() {
  if (phase === "retryable") {
    phase = "resolved";
    writes = 2;
  }
}
/** @invariant */
export const consistent = () =>
  (!reviewed || phase !== "back") &&
  (writes === 0 || reviewed) &&
  (phase !== "resolved" || writes === 2);
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
