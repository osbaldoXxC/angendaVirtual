let phase = "initial";
let pending = false;
let changed = false;
export function load() {
  if (phase === "initial") {
    phase = "waiting";
  }
}
export function bad() {
  if (phase === "waiting") {
    phase = "badPage";
  }
}
export function expired() {
  if (phase === "waiting") {
    phase = "expired";
  }
}
export function first() {
  if (phase === "waiting") {
    phase = "ready";
  }
}
export function invalid() {
  if (phase === "ready") {
    phase = "invalid";
  }
}
export function review() {
  if (phase === "ready") {
    phase = "prompt";
    pending = true;
  }
}
export function back() {
  if (phase === "prompt") {
    phase = "aborted";
    pending = false;
  }
}
export function confirm() {
  if (phase === "prompt") {
    phase = "sending";
  }
}
export function accepted() {
  if (phase === "sending") {
    phase = "saved";
    pending = false;
    changed = true;
  }
}
export function refusal() {
  if (phase === "sending") {
    phase = "refused";
    pending = false;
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
    pending = false;
    changed = true;
  }
}
/** @invariant */
export const consistent = () =>
  (!changed || !pending) &&
  (phase !== "retryable" || pending) &&
  (phase !== "aborted" || !pending);
/** @invariant */
export const reachBadPage = () => phase !== "badPage";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachAborted = () => phase !== "aborted";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
