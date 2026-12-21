let phase = "initial";
let consent = false;
export function defaults() {
  if (phase === "initial") {
    phase = "enabled";
  }
}
export function optIn() {
  if (phase === "initial") {
    phase = "chosen";
    consent = true;
  }
}
export function enable() {
  if (phase === "chosen") {
    phase = "allowed";
  }
}
export function pause() {
  if (phase === "initial") {
    phase = "paused";
  }
}
export function resume() {
  if (phase === "initial") {
    phase = "playing";
  }
}
export function stop() {
  if (phase === "initial") {
    phase = "stopped";
  }
}
export function disable() {
  if (phase === "initial") {
    phase = "disabled";
  }
}
export function unavailable() {
  if (phase === "initial") {
    phase = "notice";
  }
}
/** @invariant */
export const consistent = () => phase !== "allowed" || consent;
/** @invariant */
export const reachEnabled = () => phase !== "enabled";
/** @invariant */
export const reachAllowed = () => phase !== "allowed";
/** @invariant */
export const reachPaused = () => phase !== "paused";
/** @invariant */
export const reachPlaying = () => phase !== "playing";
/** @invariant */
export const reachStopped = () => phase !== "stopped";
/** @invariant */
export const reachDisabled = () => phase !== "disabled";
/** @invariant */
export const reachNotice = () => phase !== "notice";
