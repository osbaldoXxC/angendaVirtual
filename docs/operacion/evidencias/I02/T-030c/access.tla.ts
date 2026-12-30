let phase = "initial";
let signed = false;
let locked = true;
export function unlock() {
  if (phase === "initial") {
    phase = "device";
  }
}
export function fail() {
  if (phase === "device") {
    phase = "locked";
  }
}
export function login() {
  if (phase === "device") {
    phase = "login";
    locked = false;
  }
}
export function register() {
  if (phase === "login") {
    phase = "registration";
  }
}
export function returnLogin() {
  if (phase === "registration") {
    phase = "returned";
  }
}
export function credentials() {
  if (phase === "login") {
    phase = "pending";
  }
}
export function startError() {
  if (phase === "pending") {
    phase = "failed";
  }
}
export function challenge() {
  if (phase === "pending") {
    phase = "code";
  }
}
export function invalidCode() {
  if (phase === "code") {
    phase = "invalid";
  }
}
export function verify() {
  if (phase === "code") {
    phase = "verifying";
  }
}
export function error() {
  if (phase === "verifying") {
    phase = "error";
  }
}
export function select() {
  if (phase === "verifying") {
    phase = "selecting";
  }
}
export function replace() {
  if (phase === "selecting") {
    phase = "agenda";
    signed = true;
  }
}
export function active() {
  if (phase === "device") {
    phase = "resumed";
    signed = true;
    locked = false;
  }
}
export function background() {
  if (phase === "resumed") {
    phase = "hidden";
    signed = false;
    locked = true;
  }
}
export function logout() {
  if (phase === "resumed") {
    phase = "cleanup";
    signed = false;
    locked = true;
  }
}
export function closed() {
  if (phase === "cleanup") {
    phase = "closed";
    locked = false;
  }
}
export function retry() {
  if (phase === "cleanup") {
    phase = "recovered";
    locked = false;
  }
}
/** @invariant */
export const consistent = () =>
  (!signed || !locked) &&
  (phase !== "hidden" || !signed) &&
  (phase !== "agenda" || signed);
/** @invariant */
export const reachLocked = () => phase !== "locked";
/** @invariant */
export const reachReturned = () => phase !== "returned";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachAgenda = () => phase !== "agenda";
/** @invariant */
export const reachHidden = () => phase !== "hidden";
/** @invariant */
export const reachClosed = () => phase !== "closed";
/** @invariant */
export const reachRecovered = () => phase !== "recovered";
