let phase = "initial";
let active = false;
let published = false;
let voice = false;
export function toGlobalLimit() {
  if (phase === "initial") {
    phase = "globalLimit";
  }
}
export function toAccountLimit() {
  if (phase === "initial") {
    phase = "accountLimit";
  }
}
export function toUnavailable() {
  if (phase === "initial") {
    phase = "unavailable";
  }
}
export function toRedisFailure() {
  if (phase === "initial") {
    phase = "redisFailure";
  }
}
export function toInvalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function toClosed() {
  if (phase === "initial") {
    phase = "closed";
  }
}
export function toSubmitted() {
  if (phase === "initial") {
    phase = "submitted";
    active = true;
  }
}
export function toCancelled() {
  if (phase === "submitted") {
    phase = "cancelled";
    active = false;
  }
}
export function toDiscarded() {
  if (phase === "submitted") {
    phase = "discarded";
    active = false;
  }
}
export function toPublished() {
  if (phase === "submitted") {
    phase = "published";
    published = true;
    active = false;
  }
}
export function toExpired() {
  if (phase === "published") {
    phase = "expired";
    published = false;
  }
}
export function toRevoked() {
  if (phase === "published") {
    phase = "revoked";
    published = false;
  }
}
export function toRated() {
  if (phase === "published") {
    phase = "rated";
  }
}
export function toListening() {
  if (phase === "initial") {
    phase = "listening";
    voice = true;
  }
}
export function toTranscribed() {
  if (phase === "listening") {
    phase = "transcribed";
    voice = false;
  }
}
export function toPrepared() {
  if (phase === "listening") {
    phase = "prepared";
    voice = false;
  }
}
export function toAbandoned() {
  if (phase === "listening") {
    phase = "abandoned";
    voice = false;
  }
}
/** @invariant */
export const consistent = () =>
  !(active && published) &&
  (phase !== "rated" || published) &&
  (phase !== "listening" || voice) &&
  (phase !== "cancelled" || !active);
/** @invariant */
export const reachGlobalLimit = () => phase !== "globalLimit";
/** @invariant */
export const reachAccountLimit = () => phase !== "accountLimit";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachRedisFailure = () => phase !== "redisFailure";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachClosed = () => phase !== "closed";
/** @invariant */
export const reachSubmitted = () => phase !== "submitted";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachDiscarded = () => phase !== "discarded";
/** @invariant */
export const reachPublished = () => phase !== "published";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachRated = () => phase !== "rated";
/** @invariant */
export const reachListening = () => phase !== "listening";
/** @invariant */
export const reachTranscribed = () => phase !== "transcribed";
/** @invariant */
export const reachPrepared = () => phase !== "prepared";
/** @invariant */
export const reachAbandoned = () => phase !== "abandoned";
