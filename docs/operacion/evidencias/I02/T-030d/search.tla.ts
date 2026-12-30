let phase = "initial";
let visible = false;
export function tryoutage() {
  if (phase === "initial") {
    phase = "outage";
  }
}
export function tryexpired() {
  if (phase === "initial") {
    phase = "expired";
  }
}
export function trybadRange() {
  if (phase === "initial") {
    phase = "badRange";
  }
}
export function trynoCategory() {
  if (phase === "initial") {
    phase = "noCategory";
  }
}
export function tryempty() {
  if (phase === "initial") {
    phase = "empty";
  }
}
export function load() {
  if (phase === "initial") {
    phase = "page";
    visible = true;
  }
}
export function thennext() {
  if (phase === "page") {
    phase = "next";
    visible = false;
  }
}
export function thenmissingAnchor() {
  if (phase === "page") {
    phase = "missingAnchor";
    visible = false;
  }
}
export function thenrevoked() {
  if (phase === "page") {
    phase = "revoked";
    visible = false;
  }
}
/** @invariant */
export const consistent = () => visible === (phase === "page");
/** @invariant */
export const reachOutage = () => phase !== "outage";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachBadRange = () => phase !== "badRange";
/** @invariant */
export const reachNoCategory = () => phase !== "noCategory";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachPage = () => phase !== "page";
/** @invariant */
export const reachNext = () => phase !== "next";
/** @invariant */
export const reachMissingAnchor = () => phase !== "missingAnchor";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
