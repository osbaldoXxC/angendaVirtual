let phase = "off";
let allowed = false;
let revision = 0;
export function enable() {
  if (phase === "off") {
    phase = "enabled";
    allowed = true;
  }
}
export function start() {
  if (phase === "enabled") phase = "permission";
}
export function deny() {
  if (phase === "permission") phase = "failed";
}
export function grant() {
  if (phase === "permission") phase = "recording";
}
export function cancel() {
  if (phase === "recording") phase = "cancelled";
}
export function stop() {
  if (phase === "recording") phase = "transcribing";
}
export function revoke() {
  if (phase === "transcribing") {
    allowed = false;
    phase = "revoked";
  }
}
export function late() {
  if (phase === "revoked") phase = "ignored";
}
export function receive() {
  if (phase === "transcribing") {
    revision = 1;
    phase = "review";
  }
}
export function edit() {
  if (phase === "review") phase = "edited";
}
export function clarify() {
  if (phase === "edited") {
    phase = "clarified";
    revision = 2;
  }
}
export function submit() {
  if (phase === "clarified") {
    phase = "proposal";
    revision = 0;
  }
}
export function discard() {
  if (phase === "proposal") phase = "done";
}
/** @invariant */
export const requiresPermission = () => phase !== "recording" || allowed;
/** @invariant */
export const requiresReview = () => revision === 0 || allowed;
/** @invariant */
export const reachDenied = () => phase !== "failed";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachLate = () => phase !== "ignored";
/** @invariant */
export const reachSent = () => phase !== "done";
