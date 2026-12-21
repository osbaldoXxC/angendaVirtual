let phase = "initial";
let version = 0;
export function toInvalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function toNoCalendar() {
  if (phase === "initial") {
    phase = "noCalendar";
  }
}
export function toNoLink() {
  if (phase === "initial") {
    phase = "noLink";
  }
}
export function toDuplicate() {
  if (phase === "initial") {
    phase = "duplicate";
  }
}
export function toExpired() {
  if (phase === "initial") {
    phase = "expired";
  }
}
export function toRevoked() {
  if (phase === "initial") {
    phase = "revoked";
  }
}
export function toDenied() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function toCreated() {
  if (phase === "initial") {
    phase = "created";
    version = 1;
  }
}
export function toRetry() {
  if (phase === "created") {
    phase = "retry";
  }
}
export function toConflict() {
  if (phase === "created") {
    phase = "conflict";
  }
}
export function toMissing() {
  if (phase === "created") {
    phase = "missing";
  }
}
export function toStale() {
  if (phase === "created") {
    phase = "stale";
  }
}
export function toRetired() {
  if (phase === "created") {
    phase = "retired";
  }
}
export function toUnchanged() {
  if (phase === "created") {
    phase = "unchanged";
  }
}
export function toDuplicateEdit() {
  if (phase === "created") {
    phase = "duplicateEdit";
  }
}
export function toLinked() {
  if (phase === "created") {
    phase = "linked";
  }
}
export function toBusySeries() {
  if (phase === "created") {
    phase = "busySeries";
  }
}
export function toList() {
  if (phase === "created") {
    phase = "list";
  }
}
export function toEdited() {
  if (phase === "created") {
    phase = "edited";
    version = 2;
  }
}
export function toRemoved() {
  if (phase === "created") {
    phase = "removed";
    version = 2;
  }
}
export function toHistory() {
  if (phase === "edited") {
    phase = "history";
  }
}
export function toArchived() {
  if (phase === "removed") {
    phase = "archived";
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "created" || version === 1) &&
  ((phase !== "history" && phase !== "archived") || version === 2);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachNoCalendar = () => phase !== "noCalendar";
/** @invariant */
export const reachNoLink = () => phase !== "noLink";
/** @invariant */
export const reachDuplicate = () => phase !== "duplicate";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachCreated = () => phase !== "created";
/** @invariant */
export const reachRetry = () => phase !== "retry";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachRetired = () => phase !== "retired";
/** @invariant */
export const reachUnchanged = () => phase !== "unchanged";
/** @invariant */
export const reachDuplicateEdit = () => phase !== "duplicateEdit";
/** @invariant */
export const reachLinked = () => phase !== "linked";
/** @invariant */
export const reachBusySeries = () => phase !== "busySeries";
/** @invariant */
export const reachList = () => phase !== "list";
/** @invariant */
export const reachEdited = () => phase !== "edited";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
/** @invariant */
export const reachHistory = () => phase !== "history";
/** @invariant */
export const reachArchived = () => phase !== "archived";
