let phase = "initial";
let version = 0;
export function toInvalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function toExpired() {
  if (phase === "initial") {
    phase = "expired";
  }
}
export function toNoCalendar() {
  if (phase === "initial") {
    phase = "noCalendar";
  }
}
export function toDenied() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function toRevoked() {
  if (phase === "initial") {
    phase = "revoked";
  }
}
export function toDuplicate() {
  if (phase === "initial") {
    phase = "duplicate";
  }
}
export function toCreated() {
  if (phase === "initial") {
    phase = "created";
    version = 1;
  }
}
export function toRepeat() {
  if (phase === "created") {
    phase = "repeat";
  }
}
export function toMismatch() {
  if (phase === "created") {
    phase = "mismatch";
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
export function toLinked() {
  if (phase === "created") {
    phase = "linked";
  }
}
export function toRetired() {
  if (phase === "created") {
    phase = "retired";
  }
}
export function toSame() {
  if (phase === "created") {
    phase = "same";
  }
}
export function toDuplicateEdit() {
  if (phase === "created") {
    phase = "duplicateEdit";
  }
}
export function toBusySeries() {
  if (phase === "created") {
    phase = "busySeries";
  }
}
export function toAbsentCategory() {
  if (phase === "created") {
    phase = "absentCategory";
  }
}
export function toAssigned() {
  if (phase === "created") {
    phase = "assigned";
  }
}
export function toReminder() {
  if (phase === "created") {
    phase = "reminder";
  }
}
export function toPending() {
  if (phase === "created") {
    phase = "pending";
  }
}
export function toPast() {
  if (phase === "created") {
    phase = "past";
  }
}
export function toUnchanged() {
  if (phase === "created") {
    phase = "unchanged";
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
export function toTagged() {
  if (phase === "created") {
    phase = "tagged";
    version = 2;
  }
}
export function toRetryEdit() {
  if (phase === "edited") {
    phase = "retryEdit";
  }
}
export function toRetryRemoval() {
  if (phase === "removed") {
    phase = "retryRemoval";
  }
}
export function toRetryTag() {
  if (phase === "tagged") {
    phase = "retryTag";
  }
}
/** @invariant */
export const consistent = () =>
  version <= 2 &&
  (phase !== "created" || version === 1) &&
  (phase !== "retryTag" || version === 2);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachNoCalendar = () => phase !== "noCalendar";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachDuplicate = () => phase !== "duplicate";
/** @invariant */
export const reachCreated = () => phase !== "created";
/** @invariant */
export const reachRepeat = () => phase !== "repeat";
/** @invariant */
export const reachMismatch = () => phase !== "mismatch";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachLinked = () => phase !== "linked";
/** @invariant */
export const reachRetired = () => phase !== "retired";
/** @invariant */
export const reachSame = () => phase !== "same";
/** @invariant */
export const reachDuplicateEdit = () => phase !== "duplicateEdit";
/** @invariant */
export const reachBusySeries = () => phase !== "busySeries";
/** @invariant */
export const reachAbsentCategory = () => phase !== "absentCategory";
/** @invariant */
export const reachAssigned = () => phase !== "assigned";
/** @invariant */
export const reachReminder = () => phase !== "reminder";
/** @invariant */
export const reachPending = () => phase !== "pending";
/** @invariant */
export const reachPast = () => phase !== "past";
/** @invariant */
export const reachUnchanged = () => phase !== "unchanged";
/** @invariant */
export const reachEdited = () => phase !== "edited";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
/** @invariant */
export const reachTagged = () => phase !== "tagged";
/** @invariant */
export const reachRetryEdit = () => phase !== "retryEdit";
/** @invariant */
export const reachRetryRemoval = () => phase !== "retryRemoval";
/** @invariant */
export const reachRetryTag = () => phase !== "retryTag";
