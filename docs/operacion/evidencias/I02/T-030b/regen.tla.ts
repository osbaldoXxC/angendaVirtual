let phase = "initial";
let proof = false;
let issued = false;
export function close() {
  if (phase === "initial") {
    phase = "closed";
  }
}
export function noKey() {
  if (phase === "initial") {
    phase = "blocked";
  }
}
export function startError() {
  if (phase === "initial") {
    phase = "failed";
  }
}
export function retryStart() {
  if (phase === "initial") {
    phase = "uncertain";
  }
}
export function retry() {
  if (phase === "uncertain") {
    phase = "retried";
  }
}
export function start() {
  if (phase === "initial") {
    phase = "challenge";
  }
}
export function invalid() {
  if (phase === "challenge") {
    phase = "badCode";
  }
}
export function noResendKey() {
  if (phase === "challenge") {
    phase = "unavailable";
  }
}
export function resend() {
  if (phase === "challenge") {
    phase = "sent";
  }
}
export function rejectResend() {
  if (phase === "challenge") {
    phase = "rejected";
  }
}
export function lostResend() {
  if (phase === "challenge") {
    phase = "awaitRetry";
  }
}
export function repeat() {
  if (phase === "awaitRetry") {
    phase = "resent";
  }
}
export function rejectVerify() {
  if (phase === "challenge") {
    phase = "denied";
  }
}
export function verifyCode() {
  if (phase === "challenge") {
    phase = "verified";
    proof = true;
  }
}
export function replace() {
  if (phase === "verified") {
    phase = "done";
    proof = false;
    issued = true;
  }
}
export function refuse() {
  if (phase === "verified") {
    phase = "refused";
    proof = false;
  }
}
export function lost() {
  if (phase === "verified") {
    phase = "unknown";
    proof = false;
  }
}
/** @invariant */
export const consistent = () =>
  proof === (phase === "verified") && (!issued || phase === "done");
/** @invariant */
export const reachClosed = () => phase !== "closed";
/** @invariant */
export const reachBlocked = () => phase !== "blocked";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachRetried = () => phase !== "retried";
/** @invariant */
export const reachBadCode = () => phase !== "badCode";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachSent = () => phase !== "sent";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachResent = () => phase !== "resent";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachDone = () => phase !== "done";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachUnknown = () => phase !== "unknown";
