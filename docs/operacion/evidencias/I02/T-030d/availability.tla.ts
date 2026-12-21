let phase = "initial";
let visible = false;
export function tryexpired() {
  if (phase === "initial") {
    phase = "expired";
  }
}
export function tryoutage() {
  if (phase === "initial") {
    phase = "outage";
  }
}
export function trysameOwner() {
  if (phase === "initial") {
    phase = "sameOwner";
  }
}
export function tryinvalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function tryabsent() {
  if (phase === "initial") {
    phase = "absent";
  }
}
export function tryinactive() {
  if (phase === "initial") {
    phase = "inactive";
  }
}
export function readBusy() {
  if (phase === "initial") {
    phase = "busy";
    visible = true;
  }
}
export function thenrevoked() {
  if (phase === "busy") {
    phase = "revoked";
    visible = false;
  }
}
export function thenremoved() {
  if (phase === "busy") {
    phase = "removed";
    visible = false;
  }
}
/** @invariant */
export const consistent = () => visible === (phase === "busy");
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachOutage = () => phase !== "outage";
/** @invariant */
export const reachSameOwner = () => phase !== "sameOwner";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachAbsent = () => phase !== "absent";
/** @invariant */
export const reachInactive = () => phase !== "inactive";
/** @invariant */
export const reachBusy = () => phase !== "busy";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
