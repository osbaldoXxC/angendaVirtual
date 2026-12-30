let phase = "initial";
let snapshot = false;
let pending = false;
export function toInvalidLimit() {
  if (phase === "initial") {
    phase = "invalidLimit";
  }
}
export function toInvalidScope() {
  if (phase === "initial") {
    phase = "invalidScope";
  }
}
export function toRepeated304() {
  if (phase === "initial") {
    phase = "repeated304";
  }
}
export function toColdRetry() {
  if (phase === "initial") {
    phase = "coldRetry";
    snapshot = true;
  }
}
export function toCached() {
  if (phase === "initial") {
    phase = "cached";
    snapshot = true;
  }
}
export function toMatching() {
  if (phase === "cached") {
    phase = "matching";
    snapshot = true;
  }
}
export function toChanged() {
  if (phase === "cached") {
    phase = "changed";
    snapshot = true;
  }
}
export function toRevoked() {
  if (phase === "cached") {
    phase = "revoked";
    snapshot = false;
  }
}
export function toMissingTag() {
  if (phase === "cached") {
    phase = "missingTag";
    snapshot = false;
  }
}
export function toNoBody() {
  if (phase === "cached") {
    phase = "noBody";
    snapshot = false;
  }
}
export function toWrongTag() {
  if (phase === "cached") {
    phase = "wrongTag";
    snapshot = false;
  }
}
export function toDirty304() {
  if (phase === "cached") {
    phase = "dirty304";
    snapshot = false;
  }
}
export function toEvicted() {
  if (phase === "cached") {
    phase = "evicted";
    snapshot = false;
  }
}
export function toIsolated() {
  if (phase === "cached") {
    phase = "isolated";
  }
}
export function toReading() {
  if (phase === "cached") {
    phase = "reading";
    pending = true;
  }
}
export function toCleared() {
  if (phase === "reading") {
    phase = "cleared";
    snapshot = false;
    pending = false;
  }
}
export function toInvalidated() {
  if (phase === "reading") {
    phase = "invalidated";
    snapshot = false;
    pending = false;
  }
}
export function toReplaced() {
  if (phase === "reading") {
    phase = "replaced";
    pending = false;
  }
}
export function toRefetched() {
  if (phase === "invalidated") {
    phase = "refetched";
    snapshot = true;
  }
}
export function toPreserved() {
  if (phase === "replaced") {
    phase = "preserved";
  }
}
/** @invariant */
export const consistent = () =>
  (!pending || snapshot) &&
  (phase !== "matching" || snapshot) &&
  (phase !== "revoked" || !snapshot) &&
  (phase !== "preserved" || snapshot) &&
  (phase !== "cleared" || (!snapshot && !pending));
/** @invariant */
export const reachInvalidLimit = () => phase !== "invalidLimit";
/** @invariant */
export const reachInvalidScope = () => phase !== "invalidScope";
/** @invariant */
export const reachRepeated304 = () => phase !== "repeated304";
/** @invariant */
export const reachColdRetry = () => phase !== "coldRetry";
/** @invariant */
export const reachCached = () => phase !== "cached";
/** @invariant */
export const reachMatching = () => phase !== "matching";
/** @invariant */
export const reachChanged = () => phase !== "changed";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachMissingTag = () => phase !== "missingTag";
/** @invariant */
export const reachNoBody = () => phase !== "noBody";
/** @invariant */
export const reachWrongTag = () => phase !== "wrongTag";
/** @invariant */
export const reachDirty304 = () => phase !== "dirty304";
/** @invariant */
export const reachEvicted = () => phase !== "evicted";
/** @invariant */
export const reachIsolated = () => phase !== "isolated";
/** @invariant */
export const reachReading = () => phase !== "reading";
/** @invariant */
export const reachCleared = () => phase !== "cleared";
/** @invariant */
export const reachInvalidated = () => phase !== "invalidated";
/** @invariant */
export const reachReplaced = () => phase !== "replaced";
/** @invariant */
export const reachRefetched = () => phase !== "refetched";
/** @invariant */
export const reachPreserved = () => phase !== "preserved";
