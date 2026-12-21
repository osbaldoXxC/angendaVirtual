let phase = "initial";
let rows = 0;
let cursor = false;
export function filters() {
  if (phase === "initial") {
    phase = "edited";
  }
}
export function invalid() {
  if (phase === "edited") {
    phase = "invalid";
  }
}
export function submit() {
  if (phase === "edited") {
    phase = "waiting";
  }
}
export function bad() {
  if (phase === "waiting") {
    phase = "badPage";
  }
}
export function none() {
  if (phase === "waiting") {
    phase = "empty";
  }
}
export function partial() {
  if (phase === "waiting") {
    phase = "scanning";
    cursor = true;
  }
}
export function scan() {
  if (phase === "scanning") {
    phase = "found";
    rows = 1;
    cursor = false;
  }
}
export function first() {
  if (phase === "waiting") {
    phase = "ready";
    rows = 1;
    cursor = true;
  }
}
export function paginate() {
  if (phase === "ready") {
    phase = "paging";
  }
}
export function denied() {
  if (phase === "paging") {
    phase = "revoked";
    rows = 0;
    cursor = false;
  }
}
export function nextPage() {
  if (phase === "paging") {
    phase = "paged";
    rows = 2;
    cursor = false;
  }
}
export function open() {
  if (phase === "paged") {
    phase = "opened";
  }
}
export function reset() {
  if (phase === "ready") {
    phase = "cleared";
    rows = 0;
    cursor = false;
  }
}
/** @invariant */
export const consistent = () =>
  ((phase !== "cleared" && phase !== "revoked") || (rows === 0 && !cursor)) &&
  (phase !== "opened" || rows === 2);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachBadPage = () => phase !== "badPage";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachFound = () => phase !== "found";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachOpened = () => phase !== "opened";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
