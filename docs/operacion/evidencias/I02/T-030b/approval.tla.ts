let phase = "initial";
let locked = false;
let applied = false;
export function ask() {
  if (phase === "initial") {
    phase = "prompt";
  }
}
export function cancel() {
  if (phase === "prompt") {
    phase = "cancelled";
  }
}
export function start() {
  if (phase === "prompt") {
    phase = "starting";
    locked = true;
  }
}
export function startError() {
  if (phase === "starting") {
    phase = "failed";
    locked = false;
  }
}
export function startDenied() {
  if (phase === "starting") {
    phase = "expired";
  }
}
export function startUncertain() {
  if (phase === "starting") {
    phase = "unknown";
  }
}
export function repeatStart() {
  if (phase === "unknown") {
    phase = "restarted";
    locked = false;
  }
}
export function challenge() {
  if (phase === "starting") {
    phase = "ready";
    locked = false;
  }
}
export function invalid() {
  if (phase === "ready") {
    phase = "invalid";
  }
}
export function resend() {
  if (phase === "ready") {
    phase = "resending";
    locked = true;
  }
}
export function resendDenied() {
  if (phase === "resending") {
    phase = "unauthorized";
  }
}
export function resendFail() {
  if (phase === "resending") {
    phase = "rejected";
    locked = false;
  }
}
export function resendUncertain() {
  if (phase === "resending") {
    phase = "resendLocked";
  }
}
export function repeatResend() {
  if (phase === "resendLocked") {
    phase = "resent";
    locked = false;
  }
}
export function prepare() {
  if (phase === "ready") {
    phase = "confirming";
    locked = true;
  }
}
export function back() {
  if (phase === "confirming") {
    phase = "aborted";
    locked = false;
  }
}
export function approve() {
  if (phase === "confirming") {
    phase = "sending";
  }
}
export function denied() {
  if (phase === "sending") {
    phase = "denied";
  }
}
export function refusal() {
  if (phase === "sending") {
    phase = "refused";
    locked = false;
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
    locked = false;
    applied = true;
  }
}
export function success() {
  if (phase === "sending") {
    phase = "done";
    locked = false;
    applied = true;
  }
}
/** @invariant */
export const consistent = () =>
  (!applied || !locked) &&
  (phase !== "retryable" || locked) &&
  (phase !== "aborted" || !applied);
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRestarted = () => phase !== "restarted";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachUnauthorized = () => phase !== "unauthorized";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachResent = () => phase !== "resent";
/** @invariant */
export const reachAborted = () => phase !== "aborted";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
/** @invariant */
export const reachDone = () => phase !== "done";
