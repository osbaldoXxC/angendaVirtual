// Bounded interaction with a Spanish instruction, before any write is possible.
let phase = "empty";
let submissions = 0;
let corrected = false;
export function enter() {
  if (phase === "empty") phase = "draft";
}
export function request() {
  if (phase === "draft") {
    phase = "pending";
    submissions = 1;
  }
}
export function ask() {
  if (phase === "pending") phase = "single";
}
export function unknown() {
  if (phase === "pending") phase = "manual";
}
export function steps() {
  if (phase === "pending") phase = "multiple";
}
export function badSpans() {
  if (phase === "pending") phase = "unsafe";
}
export function invalidAnswer() {
  if (phase === "single") phase = "invalid";
}
export function complete() {
  if (phase === "invalid") {
    phase = "preview";
    corrected = true;
  }
}
export function editStep() {
  if (phase === "multiple") {
    phase = "assembled";
    corrected = true;
  }
}
export function apply() {
  if (phase === "preview" || phase === "assembled")
    phase = phase === "preview" ? "edited" : "reassembled";
}
export function resend() {
  if (phase === "edited") {
    phase = "sent";
    submissions = 2;
  }
}
export function results() {
  if (phase === "pending") phase = "results";
}
export function clear() {
  if (phase === "results") phase = "cleared";
}
export function proposal() {
  if (phase === "pending") phase = "details";
}
export function remove() {
  if (phase === "details") phase = "discarded";
}
/** @invariant */
export const explicitSubmission = () => submissions < 2 || corrected;
/** @invariant */
export const reachSingle = () => phase !== "sent";
/** @invariant */
export const reachManual = () => phase !== "manual";
/** @invariant */
export const reachMultiple = () => phase !== "reassembled";
/** @invariant */
export const reachBadSteps = () => phase !== "unsafe";
/** @invariant */
export const reachResults = () => phase !== "cleared";
/** @invariant */
export const reachDetails = () => phase !== "discarded";
