let phase = "initial";
let shown = false;
export function expireStatus() {
  if (phase === "initial") {
    phase = "unauthorized";
  }
}
export function unknown() {
  if (phase === "initial") {
    phase = "error";
  }
}
export function reload() {
  if (phase === "error") {
    phase = "recovered";
  }
}
export function issued() {
  if (phase === "initial") {
    phase = "existing";
  }
}
export function regenerate() {
  if (phase === "existing") {
    phase = "dialog";
  }
}
export function cancelRegeneration() {
  if (phase === "dialog") {
    phase = "cancelled";
  }
}
export function replace() {
  if (phase === "dialog") {
    phase = "replaced";
    shown = true;
  }
}
export function fresh() {
  if (phase === "initial") {
    phase = "freshStatus";
  }
}
export function prepare() {
  if (phase === "freshStatus") {
    phase = "confirm";
  }
}
export function back() {
  if (phase === "confirm") {
    phase = "aborted";
  }
}
export function issue() {
  if (phase === "confirm") {
    phase = "visible";
    shown = true;
  }
}
export function close() {
  if (phase === "visible") {
    phase = "closed";
    shown = false;
  }
}
export function hide() {
  if (phase === "visible") {
    phase = "hidden";
    shown = false;
  }
}
export function race() {
  if (phase === "confirm") {
    phase = "background";
  }
}
export function expireIssue() {
  if (phase === "confirm") {
    phase = "expired";
  }
}
export function conflict() {
  if (phase === "confirm") {
    phase = "conflictState";
  }
}
export function invalid() {
  if (phase === "confirm") {
    phase = "uncertain";
  }
}
/** @invariant */
export const consistent = () =>
  shown === (phase === "visible" || phase === "replaced");
/** @invariant */
export const reachUnauthorized = () => phase !== "unauthorized";
/** @invariant */
export const reachRecovered = () => phase !== "recovered";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachReplaced = () => phase !== "replaced";
/** @invariant */
export const reachAborted = () => phase !== "aborted";
/** @invariant */
export const reachClosed = () => phase !== "closed";
/** @invariant */
export const reachHidden = () => phase !== "hidden";
/** @invariant */
export const reachBackground = () => phase !== "background";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachConflictState = () => phase !== "conflictState";
/** @invariant */
export const reachUncertain = () => phase !== "uncertain";
