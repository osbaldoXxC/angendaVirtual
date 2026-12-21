let phase = "initial";
let visible = false;
let pending = false;
export function mountDetail() {
  if (phase === "initial") {
    phase = "waiting";
  }
}
export function bad() {
  if (phase === "waiting") {
    phase = "error";
  }
}
export function expired() {
  if (phase === "waiting") {
    phase = "expired";
  }
}
export function closedRecord() {
  if (phase === "waiting") {
    phase = "readonly";
    visible = true;
  }
}
export function current() {
  if (phase === "waiting") {
    phase = "ready";
    visible = true;
  }
}
export function begin() {
  if (phase === "ready") {
    phase = "locked";
    pending = true;
  }
}
export function release() {
  if (phase === "locked") {
    phase = "released";
    pending = false;
  }
}
export function reload() {
  if (phase === "released") {
    phase = "refreshing";
    visible = false;
  }
}
export function updated() {
  if (phase === "refreshing") {
    phase = "fresh";
    visible = true;
  }
}
export function unavailable() {
  if (phase === "refreshing") {
    phase = "lost";
  }
}
/** @invariant */
export const consistent = () =>
  (!pending || visible) &&
  (phase !== "lost" || !visible) &&
  (phase !== "refreshing" || !visible);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachReadonly = () => phase !== "readonly";
/** @invariant */
export const reachFresh = () => phase !== "fresh";
/** @invariant */
export const reachLost = () => phase !== "lost";
