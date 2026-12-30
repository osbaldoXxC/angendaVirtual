let phase = "initial";
let retired = false;
let writes = 0;
export function load() {
  if (phase === "initial") {
    phase = "loading";
  }
}
export function bad() {
  if (phase === "loading") {
    phase = "badPage";
  }
}
export function deny() {
  if (phase === "loading") {
    phase = "expired";
  }
}
export function catalog() {
  if (phase === "loading") {
    phase = "ready";
  }
}
export function more() {
  if (phase === "ready") {
    phase = "paged";
  }
}
export function manage() {
  if (phase === "paged") {
    phase = "managing";
  }
}
export function updated() {
  if (phase === "managing") {
    phase = "refreshed";
  }
}
export function invalidId() {
  if (phase === "paged") {
    phase = "invalidId";
  }
}
export function lookup() {
  if (phase === "paged") {
    phase = "lookup";
  }
}
export function badTarget() {
  if (phase === "lookup") {
    phase = "badTarget";
  }
}
export function historical() {
  if (phase === "lookup") {
    phase = "locked";
    retired = true;
  }
}
export function full() {
  if (phase === "lookup") {
    phase = "full";
  }
}
export function selection() {
  if (phase === "lookup") {
    phase = "editing";
  }
}
export function review() {
  if (phase === "editing") {
    phase = "prompt";
  }
}
export function back() {
  if (phase === "prompt") {
    phase = "back";
  }
}
export function confirm() {
  if (phase === "prompt") {
    phase = "saving";
    writes = 1;
  }
}
export function enter() {
  if (phase === "initial") {
    phase = "draft";
  }
}
export function invalid() {
  if (phase === "draft") {
    phase = "invalid";
  }
}
export function create() {
  if (phase === "draft") {
    phase = "creating";
    writes = 1;
  }
}
export function created() {
  if (phase === "creating") {
    phase = "created";
  }
}
export function failedCreate() {
  if (phase === "creating") {
    phase = "rejected";
  }
}
export function repeatCreate() {
  if (phase === "creating") {
    phase = "retryCreate";
  }
}
export function retryNew() {
  if (phase === "retryCreate") {
    phase = "newSaved";
    writes = 2;
  }
}
export function saved() {
  if (phase === "saving") {
    phase = "saved";
  }
}
export function conflict() {
  if (phase === "saving") {
    phase = "conflict";
  }
}
export function expired() {
  if (phase === "saving") {
    phase = "denied";
  }
}
export function uncertain() {
  if (phase === "saving") {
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
  (!retired || writes === 0) &&
  (phase !== "back" || writes === 0) &&
  (phase !== "resolved" || writes === 2);
/** @invariant */
export const reachBadPage = () => phase !== "badPage";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRefreshed = () => phase !== "refreshed";
/** @invariant */
export const reachInvalidId = () => phase !== "invalidId";
/** @invariant */
export const reachBadTarget = () => phase !== "badTarget";
/** @invariant */
export const reachLocked = () => phase !== "locked";
/** @invariant */
export const reachFull = () => phase !== "full";
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachCreated = () => phase !== "created";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachNewSaved = () => phase !== "newSaved";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
