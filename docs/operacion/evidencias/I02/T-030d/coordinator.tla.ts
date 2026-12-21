let phase = "initial";
let queued = false;
let active = false;
export function toInvalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function toExpired() {
  if (phase === "initial") {
    phase = "expired";
  }
}
export function toHidden() {
  if (phase === "initial") {
    phase = "hidden";
  }
}
export function toInactive() {
  if (phase === "initial") {
    phase = "inactive";
  }
}
export function toUnlocked() {
  if (phase === "initial") {
    phase = "unlocked";
  }
}
export function toRevoked() {
  if (phase === "initial") {
    phase = "revoked";
  }
}
export function toNoLink() {
  if (phase === "initial") {
    phase = "noLink";
  }
}
export function toDenied() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function toSaturated() {
  if (phase === "initial") {
    phase = "saturated";
  }
}
export function toUnavailable() {
  if (phase === "initial") {
    phase = "unavailable";
  }
}
export function toUserLimit() {
  if (phase === "initial") {
    phase = "userLimit";
  }
}
export function toGlobalLimit() {
  if (phase === "initial") {
    phase = "globalLimit";
  }
}
export function toWaiting() {
  if (phase === "initial") {
    phase = "waiting";
    queued = true;
  }
}
export function toExpiredWait() {
  if (phase === "waiting") {
    phase = "expiredWait";
  }
}
export function toForgotten() {
  if (phase === "waiting") {
    phase = "forgotten";
  }
}
export function toCancelled() {
  if (phase === "waiting") {
    phase = "cancelled";
  }
}
export function toLostLock() {
  if (phase === "waiting") {
    phase = "lostLock";
  }
}
export function toBusy() {
  if (phase === "waiting") {
    phase = "busy";
  }
}
export function toStopped() {
  if (phase === "waiting") {
    phase = "stopped";
  }
}
export function toOutdated() {
  if (phase === "waiting") {
    phase = "outdated";
  }
}
export function toAborted() {
  if (phase === "waiting") {
    phase = "aborted";
  }
}
export function toRunning() {
  if (phase === "waiting") {
    phase = "running";
    queued = false;
    active = true;
  }
}
export function toPending() {
  if (phase === "running") {
    phase = "pending";
  }
}
export function toTimeout() {
  if (phase === "running") {
    phase = "timeout";
  }
}
export function toStale() {
  if (phase === "running") {
    phase = "stale";
  }
}
export function toSuccess() {
  if (phase === "running") {
    phase = "success";
    active = false;
  }
}
export function toFailure() {
  if (phase === "running") {
    phase = "failure";
    active = false;
  }
}
export function toConfirmed() {
  if (phase === "pending") {
    phase = "confirmed";
    active = false;
  }
}
export function toReleased() {
  if (phase === "timeout") {
    phase = "released";
    active = false;
  }
}
export function toReconciled() {
  if (phase === "success") {
    phase = "reconciled";
  }
}
/** @invariant */
export const consistent = () =>
  !(queued && active) &&
  (phase !== "running" || active) &&
  (phase !== "pending" || active) &&
  (phase !== "confirmed" || !active) &&
  (phase !== "reconciled" || !active);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachHidden = () => phase !== "hidden";
/** @invariant */
export const reachInactive = () => phase !== "inactive";
/** @invariant */
export const reachUnlocked = () => phase !== "unlocked";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachNoLink = () => phase !== "noLink";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachSaturated = () => phase !== "saturated";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachUserLimit = () => phase !== "userLimit";
/** @invariant */
export const reachGlobalLimit = () => phase !== "globalLimit";
/** @invariant */
export const reachWaiting = () => phase !== "waiting";
/** @invariant */
export const reachExpiredWait = () => phase !== "expiredWait";
/** @invariant */
export const reachForgotten = () => phase !== "forgotten";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachLostLock = () => phase !== "lostLock";
/** @invariant */
export const reachBusy = () => phase !== "busy";
/** @invariant */
export const reachStopped = () => phase !== "stopped";
/** @invariant */
export const reachOutdated = () => phase !== "outdated";
/** @invariant */
export const reachAborted = () => phase !== "aborted";
/** @invariant */
export const reachRunning = () => phase !== "running";
/** @invariant */
export const reachPending = () => phase !== "pending";
/** @invariant */
export const reachTimeout = () => phase !== "timeout";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachSuccess = () => phase !== "success";
/** @invariant */
export const reachFailure = () => phase !== "failure";
/** @invariant */
export const reachConfirmed = () => phase !== "confirmed";
/** @invariant */
export const reachReleased = () => phase !== "released";
/** @invariant */
export const reachReconciled = () => phase !== "reconciled";
