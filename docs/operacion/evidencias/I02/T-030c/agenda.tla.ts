let phase = "initial";
let selected = false;
let busy = false;
export function resume() {
  if (phase === "initial") {
    phase = "listing";
  }
}
export function fail() {
  if (phase === "listing") {
    phase = "failed";
  }
}
export function retry() {
  if (phase === "failed") {
    phase = "empty";
  }
}
export function receive() {
  if (phase === "listing") {
    phase = "ready";
  }
}
export function more() {
  if (phase === "ready") {
    phase = "paged";
  }
}
export function open() {
  if (phase === "ready") {
    phase = "reading";
    busy = true;
  }
}
export function absent() {
  if (phase === "reading") {
    phase = "error";
    busy = false;
  }
}
export function found() {
  if (phase === "reading") {
    phase = "detail";
    busy = false;
    selected = true;
  }
}
export function panel() {
  if (phase === "detail") {
    phase = "panel";
    busy = true;
  }
}
export function close() {
  if (phase === "panel") {
    phase = "closed";
    busy = false;
  }
}
export function changed() {
  if (phase === "panel") {
    phase = "changed";
    busy = false;
    selected = false;
  }
}
export function refresh() {
  if (phase === "detail") {
    phase = "refreshed";
    selected = false;
  }
}
export function history() {
  if (phase === "reading") {
    phase = "history";
    busy = false;
    selected = true;
  }
}
export function revoke() {
  if (phase === "detail") {
    phase = "locked";
    selected = false;
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "panel" || (busy && selected)) &&
  (phase !== "locked" || !selected);
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachPaged = () => phase !== "paged";
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachClosed = () => phase !== "closed";
/** @invariant */
export const reachChanged = () => phase !== "changed";
/** @invariant */
export const reachRefreshed = () => phase !== "refreshed";
/** @invariant */
export const reachHistory = () => phase !== "history";
/** @invariant */
export const reachLocked = () => phase !== "locked";
