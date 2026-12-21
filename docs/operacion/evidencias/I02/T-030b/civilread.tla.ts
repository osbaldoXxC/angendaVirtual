let phase = "initial";
let detail = false;
let rows = 0;
export function load() {
  if (phase === "initial") {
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
export function firstPage() {
  if (phase === "loading") {
    phase = "ready";
    rows = 1;
  }
}
export function nextPage() {
  if (phase === "ready") {
    phase = "paged";
    rows = 2;
  }
}
export function restore() {
  if (phase === "paged") {
    phase = "restored";
    rows = 0;
  }
}
export function show() {
  if (phase === "loading") {
    phase = "visible";
    detail = true;
  }
}
export function close() {
  if (phase === "visible") {
    phase = "closed";
    detail = false;
  }
}
export function reload() {
  if (phase === "visible") {
    phase = "checking";
    detail = false;
  }
}
export function gone() {
  if (phase === "checking") {
    phase = "lost";
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "lost" || !detail) &&
  (phase !== "restored" || rows === 0) &&
  (phase !== "checking" || !detail);
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachRestored = () => phase !== "restored";
/** @invariant */
export const reachClosed = () => phase !== "closed";
/** @invariant */
export const reachLost = () => phase !== "lost";
