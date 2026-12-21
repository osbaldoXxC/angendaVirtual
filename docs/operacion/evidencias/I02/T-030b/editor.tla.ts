// A retry keeps the original request key, restoration starts a new mutation.
let phase = "idle";
let revision = 3;
let submitted = false;
export function fill() {
  if (phase === "idle") phase = "draft";
}
export function invalid() {
  if (phase === "draft") phase = "blocked";
}
export function submit() {
  if (phase === "draft") {
    phase = "saving";
    submitted = true;
  }
}
export function refused() {
  if (phase === "saving") phase = "refused";
}
export function overlap() {
  if (phase === "saving") phase = "intersection";
}
export function confirm() {
  if (phase === "intersection") phase = "confirmed";
}
export function uncertain() {
  if (phase === "saving" || phase === "confirmed")
    phase = phase === "saving" ? "retry" : "retryConfirmed";
}
export function retry() {
  if (phase === "retry" || phase === "retryConfirmed")
    phase = phase === "retry" ? "saved" : "savedConfirmed";
}
export function preview() {
  if (phase === "idle") phase = "checking";
}
export function changed() {
  if (phase === "checking") phase = "stale";
}
export function current() {
  if (phase === "checking") phase = "shown";
}
export function remove() {
  if (phase === "shown") {
    phase = "deleted";
    submitted = true;
    revision = 4;
  }
}
export function restore() {
  if (phase === "deleted") phase = "warning";
}
export function confirmRestore() {
  if (phase === "warning") {
    phase = "restored";
    revision = 5;
  }
}
/** @invariant */
export const noBlindDelete = () => phase !== "stale" || !submitted;
/** @invariant */
export const afterRestore = () => phase !== "restored" || revision === 5;
/** @invariant */
export const reachInvalid = () => phase !== "blocked";
/** @invariant */
export const reachRefusal = () => phase !== "refused";
/** @invariant */
export const reachUncertain = () => phase !== "saved";
/** @invariant */
export const reachOverlap = () => phase !== "savedConfirmed";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachRestore = () => phase !== "restored";
