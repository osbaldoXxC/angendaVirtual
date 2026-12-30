let phase = "initial";
let pending = false;
let consent = false;
export function open() {
  if (phase === "initial") {
    phase = "form";
  }
}
export function fill() {
  if (phase === "form") {
    phase = "draft";
  }
}
export function invalid() {
  if (phase === "draft") {
    phase = "invalid";
  }
}
export function send() {
  if (phase === "draft") {
    phase = "sending";
    pending = true;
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
    pending = false;
  }
}
export function saved() {
  if (phase === "sending") {
    phase = "saved";
    pending = false;
  }
}
export function overlap() {
  if (phase === "sending") {
    phase = "overlap";
  }
}
export function confirm() {
  if (phase === "overlap") {
    phase = "confirmed";
    consent = true;
  }
}
export function accepted() {
  if (phase === "confirmed") {
    phase = "accepted";
    pending = false;
  }
}
export function uncertain() {
  if (phase === "sending") {
    phase = "uncertain";
  }
}
export function retry() {
  if (phase === "uncertain") {
    phase = "resolved";
    pending = false;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "overlap" || (!consent && pending)) &&
  (phase !== "accepted" || consent) &&
  (phase !== "saved" || !pending);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachAccepted = () => phase !== "accepted";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
