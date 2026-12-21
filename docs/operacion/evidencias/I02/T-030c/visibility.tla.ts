let phase = "initial";
let version = 0;
let pending = false;
export function open() {
  if (phase === "initial") {
    phase = "panel";
  }
}
export function previewFail() {
  if (phase === "panel") {
    phase = "error";
  }
}
export function previewDenied() {
  if (phase === "panel") {
    phase = "unavailable";
  }
}
export function review() {
  if (phase === "panel") {
    phase = "ready";
    version = 3;
  }
}
export function missingKey() {
  if (phase === "ready") {
    phase = "noKey";
  }
}
export function confirm() {
  if (phase === "ready") {
    phase = "sending";
    pending = true;
  }
}
export function accepted() {
  if (phase === "sending") {
    phase = "saved";
    pending = false;
  }
}
export function refuse() {
  if (phase === "sending") {
    phase = "refused";
    pending = false;
  }
}
export function expired() {
  if (phase === "sending") {
    phase = "expired";
  }
}
export function conflict() {
  if (phase === "sending") {
    phase = "conflict";
    version = 0;
    pending = false;
  }
}
export function recheck() {
  if (phase === "conflict") {
    phase = "newPreview";
    version = 4;
  }
}
export function confirmAgain() {
  if (phase === "newPreview") {
    phase = "updated";
    pending = true;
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
    pending = false;
  }
}
/** @invariant */
export const consistent = () =>
  (!pending || version > 0) &&
  (phase !== "updated" || version === 4) &&
  (phase !== "conflict" || version === 0);
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachNoKey = () => phase !== "noKey";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachUpdated = () => phase !== "updated";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
