let phase = "initial";
let revoked = false;
export function deny() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function fail() {
  if (phase === "initial") {
    phase = "error";
  }
}
export function refresh() {
  if (phase === "error") {
    phase = "refreshed";
  }
}
export function waitForList() {
  if (phase === "initial") {
    phase = "loading";
  }
}
export function close() {
  if (phase === "loading") {
    phase = "closed";
  }
}
export function load() {
  if (phase === "initial") {
    phase = "ready";
  }
}
export function edit() {
  if (phase === "ready") {
    phase = "editing";
  }
}
export function cancelEdit() {
  if (phase === "editing") {
    phase = "cancelled";
  }
}
export function invalid() {
  if (phase === "editing") {
    phase = "invalidLabel";
  }
}
export function save() {
  if (phase === "editing") {
    phase = "saved";
  }
}
export function saveFail() {
  if (phase === "editing") {
    phase = "unsaved";
  }
}
export function one() {
  if (phase === "ready") {
    phase = "individual";
  }
}
export function cancelOne() {
  if (phase === "individual") {
    phase = "kept";
  }
}
export function revoke() {
  if (phase === "individual") {
    phase = "absent";
    revoked = true;
  }
}
export function revokeFail() {
  if (phase === "individual") {
    phase = "unknown";
  }
}
export function recheck() {
  if (phase === "individual") {
    phase = "uncertain";
  }
}
export function all() {
  if (phase === "ready") {
    phase = "others";
  }
}
export function cancelAll() {
  if (phase === "others") {
    phase = "retained";
  }
}
export function bulk() {
  if (phase === "others") {
    phase = "removed";
    revoked = true;
  }
}
export function bulkFail() {
  if (phase === "others") {
    phase = "unconfirmed";
  }
}
/** @invariant */
export const consistent = () =>
  revoked === (phase === "absent" || phase === "removed");
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachRefreshed = () => phase !== "refreshed";
/** @invariant */
export const reachClosed = () => phase !== "closed";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachInvalidLabel = () => phase !== "invalidLabel";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachUnsaved = () => phase !== "unsaved";
/** @invariant */
export const reachKept = () => phase !== "kept";
/** @invariant */
export const reachAbsent = () => phase !== "absent";
/** @invariant */
export const reachUnknown = () => phase !== "unknown";
/** @invariant */
export const reachUncertain = () => phase !== "uncertain";
/** @invariant */
export const reachRetained = () => phase !== "retained";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
/** @invariant */
export const reachUnconfirmed = () => phase !== "unconfirmed";
