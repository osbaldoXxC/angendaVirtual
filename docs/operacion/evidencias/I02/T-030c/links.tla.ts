let phase = "initial";
let refreshing = false;
let eligible = false;
export function lookup() {
  if (phase === "initial") {
    phase = "loading";
  }
}
export function failed() {
  if (phase === "loading") {
    phase = "error";
  }
}
export function deny() {
  if (phase === "loading") {
    phase = "expired";
  }
}
export function empty() {
  if (phase === "loading") {
    phase = "empty";
  }
}
export function first() {
  if (phase === "loading") {
    phase = "ready";
  }
}
export function nextPage() {
  if (phase === "ready") {
    phase = "paged";
  }
}
export function use() {
  if (phase === "paged") {
    phase = "used";
  }
}
export function detail() {
  if (phase === "ready") {
    phase = "opening";
  }
}
export function missing() {
  if (phase === "opening") {
    phase = "failed";
  }
}
export function expired() {
  if (phase === "opening") {
    phase = "denied";
  }
}
export function inspect() {
  if (phase === "opening") {
    phase = "view";
  }
}
export function allowed() {
  if (phase === "opening") {
    phase = "pending";
    eligible = true;
  }
}
export function notifyApplied() {
  if (phase === "pending") {
    phase = "refreshing";
    refreshing = true;
  }
}
export function applied() {
  if (phase === "refreshing") {
    phase = "done";
    refreshing = false;
    eligible = false;
  }
}
/** @invariant */
export const consistent = () =>
  (!refreshing || eligible) &&
  (phase !== "done" || !eligible) &&
  (phase !== "view" || !eligible);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachUsed = () => phase !== "used";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachView = () => phase !== "view";
/** @invariant */
export const reachDone = () => phase !== "done";
