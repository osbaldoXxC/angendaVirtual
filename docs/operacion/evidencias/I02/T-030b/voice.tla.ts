let phase = "idle";
let consent = false;
export function ask() {
  if (phase === "idle") phase = "requesting";
}
export function accept() {
  if (phase === "requesting") {
    phase = "listening";
    consent = true;
  }
}
export function closePending() {
  if (phase === "requesting") phase = "closed";
}
export function lateGrant() {
  if (phase === "closed") phase = "revoked";
}
export function invalidAudio() {
  if (phase === "listening") phase = "invalid";
}
export function upload() {
  if (phase === "listening") phase = "uploading";
}
export function replace() {
  if (phase === "uploading") phase = "replaced";
}
export function staleTranscript() {
  if (phase === "replaced") phase = "ignored";
}
export function transcript() {
  if (phase === "uploading") phase = "review";
}
export function prepare() {
  if (phase === "review") phase = "prepared";
}
export function discard() {
  if (phase === "prepared") phase = "discarded";
}
export function close() {
  if (phase === "discarded") {
    phase = "done";
    consent = false;
  }
}
export function rejectAudio() {
  if (phase === "uploading") phase = "rejected";
}
/** @invariant */
export const requiresConsent = () => phase !== "uploading" || consent;
/** @invariant */
export const closed = () =>
  (phase !== "done" && phase !== "revoked") || !consent;
/** @invariant */
export const reachLate = () => phase !== "revoked";
/** @invariant */
export const reachReplace = () => phase !== "ignored";
/** @invariant */
export const reachLocal = () => phase !== "invalid";
/** @invariant */
export const reachServer = () => phase !== "rejected";
/** @invariant */
export const reachReview = () => phase !== "done";
