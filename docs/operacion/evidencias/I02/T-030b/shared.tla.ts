let phase = "initial";
let scoped = false;
let acknowledged = false;
export function badOwners() {
  if (phase === "initial") {
    phase = "unavailable";
  }
}
export function none() {
  if (phase === "initial") {
    phase = "empty";
  }
}
export function listOwners() {
  if (phase === "initial") {
    phase = "owners";
  }
}
export function moreOwners() {
  if (phase === "owners") {
    phase = "paged";
  }
}
export function select() {
  if (phase === "paged") {
    phase = "listing";
    scoped = true;
  }
}
export function listError() {
  if (phase === "owners") {
    phase = "failed";
  }
}
export function paginate() {
  if (phase === "listing") {
    phase = "extended";
  }
}
export function switchAssigned() {
  if (phase === "listing") {
    phase = "assigned";
  }
}
export function switchShared() {
  if (phase === "assigned") {
    phase = "restored";
  }
}
export function refresh() {
  if (phase === "listing") {
    phase = "refreshed";
  }
}
export function invalidDetail() {
  if (phase === "listing") {
    phase = "rejected";
  }
}
export function inspect() {
  if (phase === "listing") {
    phase = "detail";
  }
}
export function openAssigned() {
  if (phase === "assigned") {
    phase = "assignedDetail";
  }
}
export function acknowledge() {
  if (phase === "detail") {
    phase = "accepted";
    acknowledged = true;
  }
}
export function finish() {
  if (phase === "accepted") {
    phase = "done";
  }
}
export function loseAck() {
  if (phase === "detail") {
    phase = "lost";
    scoped = false;
  }
}
export function loseComplete() {
  if (phase === "accepted") {
    phase = "revoked";
    scoped = false;
  }
}
export function loseComment() {
  if (phase === "detail") {
    phase = "hidden";
    scoped = false;
  }
}
export function readOnly() {
  if (phase === "listing") {
    phase = "locked";
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "done" || (scoped && acknowledged)) &&
  (phase !== "detail" || scoped);
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachExtended = () => phase !== "extended";
/** @invariant */
export const reachRestored = () => phase !== "restored";
/** @invariant */
export const reachRefreshed = () => phase !== "refreshed";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachDone = () => phase !== "done";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachHidden = () => phase !== "hidden";
/** @invariant */
export const reachLocked = () => phase !== "locked";
export function acknowledgeAssigned() {
  if (phase === "assignedDetail") {
    phase = "assignedAccepted";
    acknowledged = true;
  }
}
export function completeAssigned() {
  if (phase === "assignedAccepted" && acknowledged) {
    phase = "assignedDone";
  }
}
/** @invariant */
export const reachAssignedDone = () => phase !== "assignedDone";
