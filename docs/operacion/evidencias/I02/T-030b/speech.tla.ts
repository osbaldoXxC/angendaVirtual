let phase = "initial";
let active = false;
export function filter() {
  if (phase === "initial") {
    phase = "sanitized";
  }
}
export function withhold() {
  if (phase === "initial") {
    phase = "silent";
  }
}
export function reject() {
  if (phase === "initial") {
    phase = "ignored";
  }
}
export function disabled() {
  if (phase === "initial") {
    phase = "missing";
  }
}
export function failSubmit() {
  if (phase === "initial") {
    phase = "failed";
  }
}
export function revoke() {
  if (phase === "initial") {
    phase = "revoked";
  }
}
export function play() {
  if (phase === "initial") {
    phase = "submitted";
    active = true;
  }
}
export function start() {
  if (phase === "submitted") {
    phase = "playing";
  }
}
export function pause() {
  if (phase === "playing") {
    phase = "paused";
  }
}
export function resume() {
  if (phase === "paused") {
    phase = "resumed";
  }
}
export function end() {
  if (phase === "resumed") {
    phase = "finished";
    active = false;
  }
}
export function error() {
  if (phase === "playing") {
    phase = "broken";
    active = false;
  }
}
export function stop() {
  if (phase === "playing") {
    phase = "stopped";
    active = false;
  }
}
export function pauseFail() {
  if (phase === "playing") {
    phase = "pauseError";
    active = false;
  }
}
export function resumeFail() {
  if (phase === "paused") {
    phase = "resumeError";
    active = false;
  }
}
export function busy() {
  if (phase === "playing") {
    phase = "foreign";
    active = false;
  }
}
/** @invariant */
export const consistent = () =>
  active ===
  (phase === "submitted" ||
    phase === "playing" ||
    phase === "paused" ||
    phase === "resumed");
/** @invariant */
export const reachSanitized = () => phase !== "sanitized";
/** @invariant */
export const reachSilent = () => phase !== "silent";
/** @invariant */
export const reachIgnored = () => phase !== "ignored";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachFinished = () => phase !== "finished";
/** @invariant */
export const reachBroken = () => phase !== "broken";
/** @invariant */
export const reachStopped = () => phase !== "stopped";
/** @invariant */
export const reachPauseError = () => phase !== "pauseError";
/** @invariant */
export const reachResumeError = () => phase !== "resumeError";
/** @invariant */
export const reachForeign = () => phase !== "foreign";
