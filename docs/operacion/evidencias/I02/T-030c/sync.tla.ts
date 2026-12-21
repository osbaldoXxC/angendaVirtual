let phase = "initial";
let queued = false;
let sent = false;
let checked = false;
export function invalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function put() {
  if (phase === "initial") {
    phase = "queued";
    queued = true;
  }
}
export function discard() {
  if (phase === "queued") {
    phase = "discarded";
    queued = false;
  }
}
export function depend() {
  if (phase === "queued") {
    phase = "waiting";
  }
}
export function stop() {
  if (phase === "queued") {
    phase = "stopped";
  }
}
export function preview() {
  if (phase === "queued") {
    phase = "review";
  }
}
export function obsolete() {
  if (phase === "review") {
    phase = "outdated";
  }
}
export function confirm() {
  if (phase === "review") {
    phase = "confirmed";
  }
}
export function blocked() {
  if (phase === "queued") {
    phase = "blocked";
  }
}
export function revoked() {
  if (phase === "queued") {
    phase = "purged";
    queued = false;
  }
}
export function conflict() {
  if (phase === "queued") {
    phase = "conflict";
  }
}
export function inspect() {
  if (phase === "conflict") {
    phase = "current";
  }
}
export function keep() {
  if (phase === "current") {
    phase = "removed";
    queued = false;
  }
}
export function replace() {
  if (phase === "current") {
    phase = "prepared";
  }
}
export function deny() {
  if (phase === "current") {
    phase = "unresolved";
  }
}
export function lost() {
  if (phase === "conflict") {
    phase = "lost";
  }
}
export function send() {
  if (phase === "queued") {
    phase = "sending";
    checked = true;
    sent = true;
  }
}
export function apply() {
  if (phase === "sending") {
    phase = "done";
  }
}
export function refuse() {
  if (phase === "sending") {
    phase = "rejected";
    queued = false;
  }
}
export function uncertain() {
  if (phase === "sending") {
    phase = "uncertain";
  }
}
export function replay() {
  if (phase === "uncertain") {
    phase = "replayed";
  }
}
export function expire() {
  if (phase === "sending") {
    phase = "expired";
    queued = false;
  }
}
export function interrupt() {
  if (phase === "sending") {
    phase = "halted";
  }
}
/** @invariant */
export const consistent = () =>
  (!sent || checked) &&
  (phase !== "sending" || queued) &&
  (phase !== "removed" || !queued);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachDiscarded = () => phase !== "discarded";
/** @invariant */
export const reachWaiting = () => phase !== "waiting";
/** @invariant */
export const reachStopped = () => phase !== "stopped";
/** @invariant */
export const reachOutdated = () => phase !== "outdated";
/** @invariant */
export const reachConfirmed = () => phase !== "confirmed";
/** @invariant */
export const reachBlocked = () => phase !== "blocked";
/** @invariant */
export const reachPurged = () => phase !== "purged";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
/** @invariant */
export const reachPrepared = () => phase !== "prepared";
/** @invariant */
export const reachUnresolved = () => phase !== "unresolved";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachDone = () => phase !== "done";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachReplayed = () => phase !== "replayed";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachHalted = () => phase !== "halted";
