let phase = "initial";
let rows = 0;
let pending = false;
export function chooseRange() {
  if (phase === "initial") {
    phase = "range";
  }
}
export function invalidRange() {
  if (phase === "range") {
    phase = "incorrect";
  }
}
export function load() {
  if (phase === "range") {
    phase = "loading";
  }
}
export function failed() {
  if (phase === "loading") {
    phase = "failed";
  }
}
export function expired() {
  if (phase === "loading") {
    phase = "expired";
  }
}
export function none() {
  if (phase === "loading") {
    phase = "empty";
  }
}
export function first() {
  if (phase === "loading") {
    phase = "ready";
    rows = 1;
  }
}
export function more() {
  if (phase === "ready") {
    phase = "paged";
    rows = 3;
  }
}
export function lost() {
  if (phase === "paged") {
    phase = "lost";
    rows = 0;
  }
}
export function changed() {
  if (phase === "paged") {
    phase = "refreshed";
    rows = 0;
  }
}
export function fill() {
  if (phase === "initial") {
    phase = "draft";
  }
}
export function invalid() {
  if (phase === "draft") {
    phase = "invalid";
  }
}
export function create() {
  if (phase === "draft") {
    phase = "sending";
    pending = true;
  }
}
export function saved() {
  if (phase === "sending") {
    phase = "saved";
    pending = false;
  }
}
export function refuse() {
  if (phase === "sending") {
    phase = "refused";
    pending = false;
  }
}
export function unauthorized() {
  if (phase === "sending") {
    phase = "denied";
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
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "lost" || rows === 0) &&
  (phase !== "retryable" || pending) &&
  (phase !== "resolved" || !pending);
/** @invariant */
export const reachIncorrect = () => phase !== "incorrect";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachRefreshed = () => phase !== "refreshed";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
