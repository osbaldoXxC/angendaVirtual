let phase = "empty";
let rows = 0;
export function enter() {
  if (phase === "empty") phase = "range";
}
export function invalid() {
  if (phase === "range") phase = "invalid";
}
export function project() {
  if (phase === "range") phase = "loading";
}
export function rejected() {
  if (phase === "loading") phase = "refused";
}
export function malformed() {
  if (phase === "loading") phase = "error";
}
export function first() {
  if (phase === "loading") {
    phase = "ready";
    rows = 1;
  }
}
export function more() {
  if (phase === "ready") phase = "paging";
}
export function stale() {
  if (phase === "paging") {
    rows = 0;
    phase = "expired";
  }
}
export function nextPage() {
  if (phase === "paging") {
    rows = 2;
    phase = "final";
  }
}
export function changeRange() {
  if (phase === "final") {
    rows = 0;
    phase = "cleared";
  }
}
export function scan() {
  if (phase === "loading") phase = "scanning";
}
export function exhausted() {
  if (phase === "scanning") phase = "none";
}
/** @invariant */
export const isolation = () =>
  (phase !== "expired" && phase !== "cleared") || rows === 0;
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachRejected = () => phase !== "refused";
/** @invariant */
export const reachMalformed = () => phase !== "error";
/** @invariant */
export const reachStale = () => phase !== "expired";
/** @invariant */
export const reachChange = () => phase !== "cleared";
/** @invariant */
export const reachEmpty = () => phase !== "none";
