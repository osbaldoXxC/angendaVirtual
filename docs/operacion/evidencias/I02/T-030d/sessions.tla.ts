let phase = "initial";
let active = false;
let rotated = false;
export function toUnknown() {
  if (phase === "initial") {
    phase = "unknown";
  }
}
export function toSelection() {
  if (phase === "initial") {
    phase = "selection";
  }
}
export function toInvalidSelection() {
  if (phase === "initial") {
    phase = "invalidSelection";
  }
}
export function toIssued() {
  if (phase === "initial") {
    phase = "issued";
    active = true;
  }
}
export function toList() {
  if (phase === "issued") {
    phase = "list";
  }
}
export function toFailed() {
  if (phase === "issued") {
    phase = "failed";
  }
}
export function toLost() {
  if (phase === "issued") {
    phase = "lost";
  }
}
export function toDenied() {
  if (phase === "issued") {
    phase = "denied";
  }
}
export function toLabel() {
  if (phase === "issued") {
    phase = "label";
  }
}
export function toInvalidLabel() {
  if (phase === "issued") {
    phase = "invalidLabel";
  }
}
export function toOthers() {
  if (phase === "issued") {
    phase = "others";
  }
}
export function toForeign() {
  if (phase === "issued") {
    phase = "foreign";
  }
}
export function toAmbiguous() {
  if (phase === "issued") {
    phase = "ambiguous";
  }
}
export function toRevoked() {
  if (phase === "issued") {
    phase = "revoked";
  }
}
export function toMissing() {
  if (phase === "issued") {
    phase = "missing";
  }
}
export function toExpired() {
  if (phase === "issued") {
    phase = "expired";
  }
}
export function toBadRefresh() {
  if (phase === "issued") {
    phase = "badRefresh";
  }
}
export function toSelf() {
  if (phase === "issued") {
    phase = "self";
    active = false;
  }
}
export function toLogout() {
  if (phase === "issued") {
    phase = "logout";
    active = false;
  }
}
export function toRotation() {
  if (phase === "issued") {
    phase = "rotation";
    rotated = true;
  }
}
export function toReplay() {
  if (phase === "rotation") {
    phase = "replay";
    active = false;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "rotation" || active) &&
  (phase !== "replay" || (rotated && !active)) &&
  (phase !== "self" || !active);
/** @invariant */
export const reachUnknown = () => phase !== "unknown";
/** @invariant */
export const reachSelection = () => phase !== "selection";
/** @invariant */
export const reachInvalidSelection = () => phase !== "invalidSelection";
/** @invariant */
export const reachIssued = () => phase !== "issued";
/** @invariant */
export const reachList = () => phase !== "list";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachLabel = () => phase !== "label";
/** @invariant */
export const reachInvalidLabel = () => phase !== "invalidLabel";
/** @invariant */
export const reachOthers = () => phase !== "others";
/** @invariant */
export const reachForeign = () => phase !== "foreign";
/** @invariant */
export const reachAmbiguous = () => phase !== "ambiguous";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachBadRefresh = () => phase !== "badRefresh";
/** @invariant */
export const reachSelf = () => phase !== "self";
/** @invariant */
export const reachLogout = () => phase !== "logout";
/** @invariant */
export const reachRotation = () => phase !== "rotation";
/** @invariant */
export const reachReplay = () => phase !== "replay";
