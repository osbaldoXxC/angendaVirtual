let phase = "initial";
let complete = false;
export function cancel() {
  if (phase === "initial") {
    phase = "back";
  }
}
export function blank() {
  if (phase === "initial") {
    phase = "invalidEmail";
  }
}
export function fail() {
  if (phase === "initial") {
    phase = "error";
  }
}
export function request() {
  if (phase === "initial") {
    phase = "challenge";
  }
}
export function resend() {
  if (phase === "challenge") {
    phase = "resent";
  }
}
export function invalid() {
  if (phase === "challenge") {
    phase = "invalidInput";
  }
}
export function refuse() {
  if (phase === "challenge") {
    phase = "denied";
  }
}
export function verifyCode() {
  if (phase === "challenge") {
    phase = "created";
    complete = true;
  }
}
/** @invariant */
export const consistent = () => complete === (phase === "created");
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachInvalidEmail = () => phase !== "invalidEmail";
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachResent = () => phase !== "resent";
/** @invariant */
export const reachInvalidInput = () => phase !== "invalidInput";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachCreated = () => phase !== "created";
