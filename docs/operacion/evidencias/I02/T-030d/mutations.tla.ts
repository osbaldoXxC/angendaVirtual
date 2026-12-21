let phase = "initial";
let visible = false;
export function tryinvalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function tryunauthorized() {
  if (phase === "initial") {
    phase = "unauthorized";
  }
}
export function trymissing() {
  if (phase === "initial") {
    phase = "missing";
  }
}
export function trynoCategory() {
  if (phase === "initial") {
    phase = "noCategory";
  }
}
export function trystale() {
  if (phase === "initial") {
    phase = "stale";
  }
}
export function tryconflict() {
  if (phase === "initial") {
    phase = "conflict";
  }
}
export function tryunavailable() {
  if (phase === "initial") {
    phase = "unavailable";
  }
}
export function tryoverlap() {
  if (phase === "initial") {
    phase = "overlap";
  }
}
export function tryimpact() {
  if (phase === "initial") {
    phase = "impact";
  }
}
export function tryfailed() {
  if (phase === "initial") {
    phase = "failed";
  }
}
export function submit() {
  if (phase === "initial") {
    phase = "saved";
    visible = true;
  }
}
export function thenreplay() {
  if (phase === "saved") {
    phase = "replay";
    visible = false;
  }
}
export function thenkeyConflict() {
  if (phase === "saved") {
    phase = "keyConflict";
    visible = false;
  }
}
/** @invariant */
export const consistent = () => visible === (phase === "saved");
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachUnauthorized = () => phase !== "unauthorized";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachNoCategory = () => phase !== "noCategory";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachOverlap = () => phase !== "overlap";
/** @invariant */
export const reachImpact = () => phase !== "impact";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachReplay = () => phase !== "replay";
/** @invariant */
export const reachKeyConflict = () => phase !== "keyConflict";
