let phase = "initial";
let recording = false;
export function preflight() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function refuse() {
  if (phase === "initial") {
    phase = "rejected";
  }
}
export function latePermission() {
  if (phase === "initial") {
    phase = "late";
  }
}
export function start() {
  if (phase === "initial") {
    phase = "capturing";
    recording = true;
  }
}
export function feed() {
  if (phase === "capturing") {
    phase = "sound";
  }
}
export function stop() {
  if (phase === "sound") {
    phase = "saved";
    recording = false;
  }
}
export function timeout() {
  if (phase === "sound") {
    phase = "elapsed";
    recording = false;
  }
}
export function limit() {
  if (phase === "capturing") {
    phase = "full";
    recording = false;
  }
}
export function interrupt() {
  if (phase === "sound") {
    phase = "aborted";
    recording = false;
  }
}
export function endTrack() {
  if (phase === "sound") {
    phase = "ended";
    recording = false;
  }
}
export function badSample() {
  if (phase === "capturing") {
    phase = "corrupt";
    recording = false;
  }
}
export function silence() {
  if (phase === "capturing") {
    phase = "empty";
    recording = false;
  }
}
/** @invariant */
export const consistent = () =>
  recording === (phase === "capturing" || phase === "sound");
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachLate = () => phase !== "late";
/** @invariant */
export const reachSaved = () => phase !== "saved";
/** @invariant */
export const reachElapsed = () => phase !== "elapsed";
/** @invariant */
export const reachFull = () => phase !== "full";
/** @invariant */
export const reachAborted = () => phase !== "aborted";
/** @invariant */
export const reachEnded = () => phase !== "ended";
/** @invariant */
export const reachCorrupt = () => phase !== "corrupt";
/** @invariant */
export const reachEmpty = () => phase !== "empty";
