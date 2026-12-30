// The view only issues an operation after an explicit choice.
let phase = "blank";
let sent = 0;
export function typeInstruction() {
  if (phase === "blank") phase = "draft";
}
export function submit() {
  if (phase === "draft") phase = "checking";
}
export function receive() {
  if (phase === "checking") phase = "review";
}
export function invalid() {
  if (phase === "checking") phase = "unsupported";
}
export function unauthorized() {
  if (phase === "checking") phase = "denied";
}
export function expire() {
  if (phase === "review") phase = "expired";
}
export function hide() {
  if (phase === "review") phase = "cleared";
}
export function discard() {
  if (phase === "review") {
    phase = "discarded";
    sent = 1;
  }
}
export function confirm() {
  if (phase === "review") {
    phase = "conflict";
    sent = 1;
  }
}
export function acceptOverlap() {
  if (phase === "conflict") {
    phase = "applied";
    sent = 2;
  }
}
/** @invariant */
export const noImplicitChoice = () => phase !== "review" || sent === 0;
/** @invariant */
export const requiresSecondChoice = () => phase !== "applied" || sent === 2;
/** @invariant */
export const reachConflict = () => phase !== "applied";
/** @invariant */
export const reachDiscard = () => phase !== "discarded";
/** @invariant */
export const reachHide = () => phase !== "cleared";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachUnauthorized = () => phase !== "denied";
/** @invariant */
export const reachInvalid = () => phase !== "unsupported";
