let phase = "initial";
let version = 0;
export function toEmpty() {
  if (phase === "initial") {
    phase = "empty";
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
export function toPrivate() {
  if (phase === "initial") {
    phase = "private";
  }
}
export function toGone() {
  if (phase === "initial") {
    phase = "gone";
  }
}
export function toExpired() {
  if (phase === "initial") {
    phase = "expired";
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
export function toStale() {
  if (phase === "initial") {
    phase = "stale";
  }
}
export function toCancelled() {
  if (phase === "initial") {
    phase = "cancelled";
  }
}
export function toPast() {
  if (phase === "initial") {
    phase = "past";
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
export function toList() {
  if (phase === "created") {
    phase = "list";
  }
}
export function toRemoved() {
  if (phase === "created") {
    phase = "removed";
  }
}
export function toRevision() {
  if (phase === "created") {
    phase = "revision";
  }
}
export function toDeleted() {
  if (phase === "created") {
    phase = "deleted";
  }
}
export function toEdit() {
  if (phase === "created") {
    phase = "edit";
    version = 2;
  }
}
export function toErase() {
  if (phase === "created") {
    phase = "erase";
    version = 2;
  }
}
export function toUpdated() {
  if (phase === "edit") {
    phase = "updated";
  }
}
export function toAbsent() {
  if (phase === "erase") {
    phase = "absent";
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "updated" || version === 2) &&
  (phase !== "retry" || version === 1) &&
  (phase !== "absent" || version === 2);
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachNoCalendar = () => phase !== "noCalendar";
/** @invariant */
export const reachNoLink = () => phase !== "noLink";
/** @invariant */
export const reachPrivate = () => phase !== "private";
/** @invariant */
export const reachGone = () => phase !== "gone";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachPast = () => phase !== "past";
/** @invariant */
export const reachCreated = () => phase !== "created";
/** @invariant */
export const reachRetry = () => phase !== "retry";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachList = () => phase !== "list";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
/** @invariant */
export const reachRevision = () => phase !== "revision";
/** @invariant */
export const reachDeleted = () => phase !== "deleted";
/** @invariant */
export const reachEdit = () => phase !== "edit";
/** @invariant */
export const reachErase = () => phase !== "erase";
/** @invariant */
export const reachUpdated = () => phase !== "updated";
/** @invariant */
export const reachAbsent = () => phase !== "absent";
