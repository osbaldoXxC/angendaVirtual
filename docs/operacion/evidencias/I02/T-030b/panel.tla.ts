let phase = "initial";
let reviewed = false;
let writes = 0;
export function load() {
  if (phase === "initial") {
    phase = "loading";
  }
}
export function pageError() {
  if (phase === "loading") {
    phase = "invalidPage";
  }
}
export function unauthorized() {
  if (phase === "loading") {
    phase = "signedOut";
  }
}
export function stale() {
  if (phase === "loading") {
    phase = "conflict";
  }
}
export function received() {
  if (phase === "loading") {
    phase = "ready";
  }
}
export function paginate() {
  if (phase === "ready") {
    phase = "paged";
  }
}
export function select() {
  if (phase === "ready") {
    phase = "editing";
  }
}
export function rejectInput() {
  if (phase === "editing") {
    phase = "invalid";
  }
}
export function review() {
  if (phase === "editing") {
    phase = "prompt";
    reviewed = true;
  }
}
export function cancelExisting() {
  if (phase === "ready") {
    phase = "promptCancel";
    reviewed = true;
  }
}
export function confirmCancel() {
  if (phase === "promptCancel") {
    phase = "removed";
    writes = 1;
  }
}
export function back() {
  if (phase === "prompt") {
    phase = "aborted";
    reviewed = false;
  }
}
export function confirm() {
  if (phase === "prompt") {
    phase = "sending";
    writes = 1;
  }
}
export function scheduled() {
  if (phase === "sending") {
    phase = "created";
  }
}
export function refusal() {
  if (phase === "sending") {
    phase = "refused";
  }
}
export function uncertain() {
  if (phase === "sending") {
    phase = "retryable";
  }
}
export function retry() {
  if (phase === "retryable") {
    phase = "resolved";
    writes = 2;
  }
}
/** @invariant */
export const consistent = () =>
  (writes === 0 || reviewed) &&
  (phase !== "resolved" || writes === 2) &&
  (phase !== "aborted" || writes === 0);
/** @invariant */
export const reachInvalidPage = () => phase !== "invalidPage";
/** @invariant */
export const reachSignedOut = () => phase !== "signedOut";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachPaged = () => phase !== "paged";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
/** @invariant */
export const reachAborted = () => phase !== "aborted";
/** @invariant */
export const reachCreated = () => phase !== "created";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
