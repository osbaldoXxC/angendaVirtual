let phase = "initial";
let contacted = false;
let authenticated = false;
export function withoutCookie() {
  if (phase === "initial") {
    phase = "anonymous";
  }
}
export function conflictingCredentials() {
  if (phase === "initial") {
    phase = "ambiguous";
  }
}
export function expiredSession() {
  if (phase === "initial") {
    phase = "expired";
    contacted = true;
  }
}
export function databaseFailure() {
  if (phase === "initial") {
    phase = "offline";
    contacted = true;
  }
}
export function openSession() {
  if (phase === "initial") {
    phase = "identified";
    contacted = true;
    authenticated = true;
  }
}
export function readEmpty() {
  if (phase === "identified") {
    phase = "empty";
  }
}
export function readMissing() {
  if (phase === "identified") {
    phase = "missing";
  }
}
export function loseSession() {
  if (phase === "identified") {
    phase = "revoked";
    authenticated = false;
  }
}
/** @invariant */
export const consistent = () =>
  (!authenticated || contacted) &&
  ((phase !== "empty" && phase !== "missing") || authenticated) &&
  (phase !== "revoked" || !authenticated);
/** @invariant */
export const reachAnonymous = () => phase !== "anonymous";
/** @invariant */
export const reachAmbiguous = () => phase !== "ambiguous";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachOffline = () => phase !== "offline";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
