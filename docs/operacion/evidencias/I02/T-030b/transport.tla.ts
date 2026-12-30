// Observable job phases. Each read refers to the same admitted job.
let phase = "idle";
let active = false;
export function submit() {
  if (phase === "idle") phase = "checking";
}
export function rejectScope() {
  if (phase === "checking") phase = "refused";
}
export function admit() {
  if (phase === "checking") {
    phase = "waiting";
    active = true;
  }
}
export function stopBeforeReceipt() {
  if (phase === "checking") phase = "closing";
}
export function lateReceipt() {
  if (phase === "closing") phase = "cancelled";
}
export function queue() {
  if (phase === "waiting") phase = "queued";
}
export function temporaryFailure() {
  if (phase === "queued") phase = "backoff";
}
export function run() {
  if (phase === "backoff") phase = "running";
}
export function finish() {
  if (phase === "running") phase = "prepared";
}
export function feedback() {
  if (phase === "prepared") phase = "rated";
}
export function click() {
  if (phase === "rated") phase = "answered";
}
export function expire() {
  if (phase === "waiting") {
    phase = "expired";
    active = false;
  }
}
export function close() {
  if (phase === "answered") {
    phase = "closed";
    active = false;
  }
}
/** @invariant */
export const requiresJob = () => phase !== "prepared" || active;
/** @invariant */
export const invalidated = () =>
  (phase !== "expired" && phase !== "closed" && phase !== "cancelled") ||
  !active;
/** @invariant */
export const reachReview = () => phase !== "closed";
/** @invariant */
export const reachRefusal = () => phase !== "refused";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
