let phase = "initial";
let visible = false;
export function trybadCursor() {
  if (phase === "initial") {
    phase = "badCursor";
  }
}
export function load() {
  if (phase === "initial") {
    phase = "page";
    visible = true;
  }
}
export function thenlast() {
  if (phase === "page") {
    phase = "last";
    visible = false;
  }
}
export function thenremoved() {
  if (phase === "page") {
    phase = "removed";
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
export const reachBadCursor = () => phase !== "badCursor";
/** @invariant */
export const reachPage = () => phase !== "page";
/** @invariant */
export const reachLast = () => phase !== "last";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
