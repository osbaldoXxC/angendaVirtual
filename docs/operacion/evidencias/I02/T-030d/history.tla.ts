let phase = "initial";
let saved = false;
let rated = false;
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
export function toRevoked() {
  if (phase === "initial") {
    phase = "revoked";
  }
}
export function toInactive() {
  if (phase === "initial") {
    phase = "inactive";
  }
}
export function toDenied() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function toMissing() {
  if (phase === "initial") {
    phase = "missing";
  }
}
export function toLinkChanged() {
  if (phase === "initial") {
    phase = "linkChanged";
  }
}
export function toRecorded() {
  if (phase === "initial") {
    phase = "recorded";
    saved = true;
  }
}
export function toAppended() {
  if (phase === "recorded") {
    phase = "appended";
  }
}
export function toList() {
  if (phase === "recorded") {
    phase = "list";
  }
}
export function toRead() {
  if (phase === "recorded") {
    phase = "read";
  }
}
export function toRename() {
  if (phase === "recorded") {
    phase = "rename";
  }
}
export function toStale() {
  if (phase === "recorded") {
    phase = "stale";
  }
}
export function toEmpty() {
  if (phase === "recorded") {
    phase = "empty";
  }
}
export function toPurged() {
  if (phase === "recorded") {
    phase = "purged";
  }
}
export function toDeleteAll() {
  if (phase === "recorded") {
    phase = "deleteAll";
    saved = false;
  }
}
export function toDeleteOne() {
  if (phase === "recorded") {
    phase = "deleteOne";
    saved = false;
  }
}
export function toDeleteMessage() {
  if (phase === "recorded") {
    phase = "deleteMessage";
    saved = false;
  }
}
export function toRating() {
  if (phase === "recorded") {
    phase = "rating";
    rated = true;
  }
}
export function toDuplicate() {
  if (phase === "rating") {
    phase = "duplicate";
  }
}
export function toConflict() {
  if (phase === "rating") {
    phase = "conflict";
  }
}
export function toObsolete() {
  if (phase === "rating") {
    phase = "obsolete";
  }
}
export function toFuture() {
  if (phase === "rating") {
    phase = "future";
  }
}
export function toLost() {
  if (phase === "rating") {
    phase = "lost";
  }
}
export function toStaleLink() {
  if (phase === "rating") {
    phase = "staleLink";
  }
}
export function toOld() {
  if (phase === "rating") {
    phase = "old";
  }
}
export function toRemoved() {
  if (phase === "rating") {
    phase = "removed";
  }
}
/** @invariant */
export const consistent = () =>
  (!rated || saved) &&
  (phase !== "deleteAll" || !saved) &&
  (phase !== "appended" || saved);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachInactive = () => phase !== "inactive";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachLinkChanged = () => phase !== "linkChanged";
/** @invariant */
export const reachRecorded = () => phase !== "recorded";
/** @invariant */
export const reachAppended = () => phase !== "appended";
/** @invariant */
export const reachList = () => phase !== "list";
/** @invariant */
export const reachRead = () => phase !== "read";
/** @invariant */
export const reachRename = () => phase !== "rename";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachPurged = () => phase !== "purged";
/** @invariant */
export const reachDeleteAll = () => phase !== "deleteAll";
/** @invariant */
export const reachDeleteOne = () => phase !== "deleteOne";
/** @invariant */
export const reachDeleteMessage = () => phase !== "deleteMessage";
/** @invariant */
export const reachRating = () => phase !== "rating";
/** @invariant */
export const reachDuplicate = () => phase !== "duplicate";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachObsolete = () => phase !== "obsolete";
/** @invariant */
export const reachFuture = () => phase !== "future";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachStaleLink = () => phase !== "staleLink";
/** @invariant */
export const reachOld = () => phase !== "old";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
