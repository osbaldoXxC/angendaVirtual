let phase = "initial";
let persisted = false;
export function lookup() {
  if (phase === "initial") {
    phase = "absent";
  }
}
export function create() {
  if (phase === "absent") {
    phase = "writing";
  }
}
export function readback() {
  if (phase === "writing") {
    phase = "saved";
    persisted = true;
  }
}
export function mismatch() {
  if (phase === "writing") {
    phase = "unverified";
  }
}
export function invalid() {
  if (phase === "absent") {
    phase = "badKey";
  }
}
export function existing() {
  if (phase === "initial") {
    phase = "known";
    persisted = true;
  }
}
export function invalidStored() {
  if (phase === "initial") {
    phase = "corrupt";
  }
}
export function reuse() {
  if (phase === "saved") {
    phase = "reused";
  }
}
export function writeRefresh() {
  if (phase === "initial") {
    phase = "refresh";
    persisted = true;
  }
}
export function readRefresh() {
  if (phase === "refresh") {
    phase = "retrieved";
  }
}
export function remove() {
  if (phase === "retrieved") {
    phase = "cleared";
    persisted = false;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "reused" || persisted) && (phase !== "cleared" || !persisted);
/** @invariant */
export const reachUnverified = () => phase !== "unverified";
/** @invariant */
export const reachBadKey = () => phase !== "badKey";
/** @invariant */
export const reachKnown = () => phase !== "known";
/** @invariant */
export const reachCorrupt = () => phase !== "corrupt";
/** @invariant */
export const reachReused = () => phase !== "reused";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
