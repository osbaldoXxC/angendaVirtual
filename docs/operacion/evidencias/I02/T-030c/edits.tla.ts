let phase = "closed";
let locked = false;
let saved = false;
export function open() {
  if (phase === "closed") phase = "editing";
}
export function edit() {
  if (phase === "editing") phase = "dirty";
}
export function invalid() {
  if (phase === "dirty") phase = "error";
}
export function review() {
  if (phase === "dirty") {
    locked = true;
    phase = "pending";
  }
}
export function back() {
  if (phase === "pending") {
    locked = false;
    phase = "back";
  }
}
export function cancel() {
  if (phase === "back") phase = "cancelled";
}
export function save() {
  if (phase === "pending") phase = "sent";
}
export function conflict() {
  if (phase === "sent") {
    locked = false;
    phase = "conflict";
  }
}
export function unauthorized() {
  if (phase === "sent") phase = "unauthorized";
}
export function uncertain() {
  if (phase === "sent") phase = "retry";
}
export function retry() {
  if (phase === "retry") {
    locked = false;
    saved = true;
    phase = "saved";
  }
}
/** @invariant */
export const keepPending = () => phase !== "retry" || locked;
/** @invariant */
export const release = () => !saved || !locked;
/** @invariant */
export const reachInvalid = () => phase !== "error";
/** @invariant */
export const reachBack = () => phase !== "cancelled";
/** @invariant */
export const reachConflict = () => phase !== "conflict";
/** @invariant */
export const reachUnauthorized = () => phase !== "unauthorized";
/** @invariant */
export const reachRetry = () => phase !== "saved";
