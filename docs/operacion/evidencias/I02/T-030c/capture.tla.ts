let phase = "initial";
let verified = false;
export function load() {
  if (phase === "initial") {
    phase = "online";
  }
}
export function save() {
  if (phase === "online") {
    phase = "pending";
  }
}
export function deny() {
  if (phase === "pending") {
    phase = "revoked";
  }
}
export function reject() {
  if (phase === "pending") {
    phase = "failed";
  }
}
export function recover() {
  if (phase === "pending") {
    phase = "existing";
  }
}
export function validate() {
  if (phase === "pending") {
    phase = "saved";
    verified = true;
  }
}
/** @invariant */
export const consistent = () => phase !== "saved" || verified;
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachExisting = () => phase !== "existing";
/** @invariant */
export const reachSaved = () => phase !== "saved";
