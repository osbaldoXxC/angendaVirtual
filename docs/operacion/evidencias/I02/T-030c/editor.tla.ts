let phase = "initial";
let locked = false;
let version = 3;
let preview = false;
export function fill() {
  if (phase === "initial") {
    phase = "ready";
  }
}
export function reject() {
  if (phase === "ready") {
    phase = "invalid";
  }
}
export function noKey() {
  if (phase === "ready") {
    phase = "keyError";
  }
}
export function submit() {
  if (phase === "ready") {
    phase = "sending";
    locked = true;
  }
}
export function expired() {
  if (phase === "sending") {
    phase = "expired";
  }
}
export function refused() {
  if (phase === "sending") {
    phase = "refused";
    locked = false;
  }
}
export function overlap() {
  if (phase === "sending") {
    phase = "overlap";
  }
}
export function confirm() {
  if (phase === "overlap") {
    phase = "confirmed";
    locked = false;
  }
}
export function uncertain() {
  if (phase === "sending") {
    phase = "retrying";
  }
}
export function retry() {
  if (phase === "retrying") {
    phase = "resolved";
    locked = false;
  }
}
export function ack() {
  if (phase === "sending") {
    phase = "saved";
    locked = false;
  }
}
export function inspect() {
  if (phase === "initial") {
    phase = "reading";
  }
}
export function stale() {
  if (phase === "reading") {
    phase = "stale";
  }
}
export function lost() {
  if (phase === "reading") {
    phase = "denied";
  }
}
export function current() {
  if (phase === "reading") {
    phase = "checked";
    preview = true;
  }
}
export function remove() {
  if (phase === "checked") {
    phase = "deleting";
    locked = true;
  }
}
export function retryDelete() {
  if (phase === "deleting") {
    phase = "failedDelete";
  }
}
export function repeat() {
  if (phase === "failedDelete") {
    phase = "removed";
    locked = false;
    version = 4;
  }
}
export function deleted() {
  if (phase === "deleting") {
    phase = "removedDirect";
    locked = false;
    version = 4;
  }
}
export function restore() {
  if (phase === "removedDirect") {
    phase = "confirming";
  }
}
export function back() {
  if (phase === "confirming") {
    phase = "cancelled";
  }
}
export function accept() {
  if (phase === "confirming") {
    phase = "restoring";
    locked = true;
  }
}
export function restored() {
  if (phase === "restoring") {
    phase = "restored";
    locked = false;
    version = 5;
  }
}
/** @invariant */
export const consistent = () =>
  (version === 3 || preview) &&
  (phase !== "restored" || version === 5) &&
  (phase !== "retrying" || locked) &&
  (phase !== "saved" || !locked);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachKeyError = () => phase !== "keyError";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachConfirmed = () => phase !== "confirmed";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachRestored = () => phase !== "restored";
