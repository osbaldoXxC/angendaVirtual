let phase = "initial";
let active = false;
let retry = false;
export function rejectDates() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function expirePreview() {
  if (phase === "initial") {
    phase = "expired";
  }
}
export function badPreview() {
  if (phase === "initial") {
    phase = "failed";
  }
}
export function calculate() {
  if (phase === "initial") {
    phase = "page";
    active = true;
  }
}
export function more() {
  if (phase === "page") {
    phase = "full";
  }
}
export function adjust() {
  if (phase === "full") {
    phase = "cleared";
    active = false;
  }
}
export function noDates() {
  if (phase === "initial") {
    phase = "empty";
    active = true;
  }
}
export function save() {
  if (phase === "page") {
    phase = "saved";
  }
}
export function rejectDraft() {
  if (phase === "page") {
    phase = "rejected";
  }
}
export function expireDraft() {
  if (phase === "page") {
    phase = "denied";
  }
}
export function uncertain() {
  if (phase === "page") {
    phase = "pending";
    retry = true;
  }
}
export function retrySame() {
  if (phase === "pending") {
    phase = "confirmed";
    retry = false;
  }
}
/** @invariant */
export const consistent = () =>
  (!retry || active) &&
  (phase !== "saved" || active) &&
  (phase !== "cleared" || !active);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachConfirmed = () => phase !== "confirmed";
