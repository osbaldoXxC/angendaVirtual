let phase = "initial";
let loaded = false;
let writes = 0;
export function load() {
  if (phase === "initial") {
    phase = "waiting";
  }
}
export function failed() {
  if (phase === "waiting") {
    phase = "error";
  }
}
export function expired() {
  if (phase === "waiting") {
    phase = "expired";
  }
}
export function accept() {
  if (phase === "waiting") {
    phase = "ready";
    loaded = true;
  }
}
export function edit() {
  if (phase === "ready") {
    phase = "draft";
  }
}
export function reject() {
  if (phase === "draft") {
    phase = "invalid";
  }
}
export function save() {
  if (phase === "draft") {
    phase = "saving";
    writes = 1;
  }
}
export function denied() {
  if (phase === "saving") {
    phase = "denied";
  }
}
export function conflict() {
  if (phase === "saving") {
    phase = "conflict";
  }
}
export function success() {
  if (phase === "saving") {
    phase = "saved";
  }
}
export function uncertain() {
  if (phase === "saving") {
    phase = "uncertain";
    loaded = false;
  }
}
export function reload() {
  if (phase === "uncertain") {
    phase = "recovered";
    loaded = true;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "uncertain" || !loaded) &&
  (phase !== "saved" || writes === 1) &&
  (phase !== "invalid" || writes === 0);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachRecovered = () => phase !== "recovered";
