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
export function trynoCalendar() {
  if (phase === "initial") {
    phase = "noCalendar";
  }
}
export function readOwn() {
  if (phase === "initial") {
    phase = "loaded";
    visible = true;
  }
}
export function thenweak() {
  if (phase === "loaded") {
    phase = "weak";
    visible = false;
  }
}
export function thenstrong() {
  if (phase === "loaded") {
    phase = "strong";
    visible = false;
  }
}
export function thenrevoked() {
  if (phase === "loaded") {
    phase = "revoked";
    visible = false;
  }
}
export function thenchanged() {
  if (phase === "loaded") {
    phase = "changed";
    visible = false;
  }
}
export function thenlist() {
  if (phase === "loaded") {
    phase = "list";
    visible = false;
  }
}
export function thennext() {
  if (phase === "loaded") {
    phase = "next";
    visible = false;
  }
}
export function theninvalidCursor() {
  if (phase === "loaded") {
    phase = "invalidCursor";
    visible = false;
  }
}
export function thenlost() {
  if (phase === "loaded") {
    phase = "lost";
    visible = false;
  }
}
/** @invariant */
export const consistent = () => visible === (phase === "loaded");
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachOutage = () => phase !== "outage";
/** @invariant */
export const reachNoCalendar = () => phase !== "noCalendar";
/** @invariant */
export const reachLoaded = () => phase !== "loaded";
/** @invariant */
export const reachWeak = () => phase !== "weak";
/** @invariant */
export const reachStrong = () => phase !== "strong";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachChanged = () => phase !== "changed";
/** @invariant */
export const reachList = () => phase !== "list";
/** @invariant */
export const reachNext = () => phase !== "next";
/** @invariant */
export const reachInvalidCursor = () => phase !== "invalidCursor";
/** @invariant */
export const reachLost = () => phase !== "lost";
