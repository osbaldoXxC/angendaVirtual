let phase = "initial";
let seen = false;
let authorized = false;
export function connect() {
  if (phase === "initial") {
    phase = "online";
  }
}
export function deletion() {
  if (phase === "online") {
    phase = "impact";
    seen = true;
  }
}
export function confirmDeletion() {
  if (phase === "impact") {
    phase = "removed";
  }
}
export function compare() {
  if (phase === "online") {
    phase = "comparing";
    seen = true;
  }
}
export function select() {
  if (phase === "comparing") {
    phase = "chosen";
  }
}
export function combine() {
  if (phase === "chosen") {
    phase = "combined";
  }
}
export function resolve() {
  if (phase === "comparing") {
    phase = "resolved";
  }
}
export function keep() {
  if (phase === "comparing") {
    phase = "kept";
  }
}
export function inspect() {
  if (phase === "online") {
    phase = "preview";
    seen = true;
  }
}
export function request() {
  if (phase === "preview") {
    phase = "challenge";
  }
}
export function send() {
  if (phase === "challenge") {
    phase = "sent";
    authorized = true;
  }
}
export function retry() {
  if (phase === "sent") {
    phase = "approved";
  }
}
export function invalid() {
  if (phase === "challenge") {
    phase = "invalid";
  }
}
export function sync() {
  if (phase === "online") {
    phase = "synced";
  }
}
export function fail() {
  if (phase === "online") {
    phase = "failed";
  }
}
export function revoked() {
  if (phase === "online") {
    phase = "revoked";
  }
}
/** @invariant */
export const consistent = () =>
  (!authorized || seen) &&
  (phase !== "approved" || authorized) &&
  (phase !== "removed" || seen);
/** @invariant */
export const reachRemoved = () => phase !== "removed";
/** @invariant */
export const reachCombined = () => phase !== "combined";
/** @invariant */
export const reachResolved = () => phase !== "resolved";
/** @invariant */
export const reachKept = () => phase !== "kept";
/** @invariant */
export const reachApproved = () => phase !== "approved";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachSynced = () => phase !== "synced";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
