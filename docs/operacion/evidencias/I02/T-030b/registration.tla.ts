let phase = "initial";
let verified = false;
export function leave() {
  if (phase === "initial") {
    phase = "left";
  }
}
export function failRequest() {
  if (phase === "initial") {
    phase = "failed";
  }
}
export function requestCode() {
  if (phase === "initial") {
    phase = "requested";
  }
}
export function resend() {
  if (phase === "requested") {
    phase = "resent";
  }
}
export function failResend() {
  if (phase === "requested") {
    phase = "unavailable";
  }
}
export function mismatch() {
  if (phase === "requested") {
    phase = "invalid";
  }
}
export function rejectCode() {
  if (phase === "requested") {
    phase = "denied";
  }
}
export function acceptCode() {
  if (phase === "requested") {
    phase = "done";
    verified = true;
  }
}
export function returnLogin() {
  if (phase === "done") {
    phase = "login";
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "done" && phase !== "login") || verified;
/** @invariant */
export const reachLeft = () => phase !== "left";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachResent = () => phase !== "resent";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachLogin = () => phase !== "login";
