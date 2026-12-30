let phase = "initial";
let count = 0;
let visible = false;
export function refresh() {
  if (phase === "initial") phase = "loading";
}
export function empty() {
  if (phase === "loading") phase = "empty";
}
export function badPage() {
  if (phase === "loading") phase = "error";
}
export function first() {
  if (phase === "loading") {
    phase = "ready";
    count = 1;
  }
}
export function next() {
  if (phase === "ready") phase = "paging";
}
export function appendPage() {
  if (phase === "paging") {
    phase = "final";
    count = 2;
  }
}
export function refusePage() {
  if (phase === "paging") {
    phase = "denied";
    count = 0;
  }
}
export function detail() {
  if (phase === "ready") phase = "opening";
}
export function show() {
  if (phase === "opening") {
    phase = "shown";
    visible = true;
  }
}
export function reopen() {
  if (phase === "shown") {
    phase = "reloading";
    visible = false;
  }
}
export function lost() {
  if (phase === "reloading") {
    phase = "revoked";
    count = 0;
  }
}
export function missing() {
  if (phase === "reloading") phase = "missing";
}
export function malformed() {
  if (phase === "reloading") phase = "failed";
}
export function replaceList() {
  if (phase === "shown") {
    phase = "replaced";
    count = 0;
    visible = false;
  }
}
/** @invariant */
export const privacy = () =>
  (!visible || count === 1) && (phase !== "revoked" || count === 0);
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachFinal = () => phase !== "final";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachReplaced = () => phase !== "replaced";
