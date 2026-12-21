// Both selectors page a read-only catalog; selecting never writes an appointment.
let phase = "closed";
let pages = 0;
let selected = false;
export function load() {
  if (phase === "closed") phase = "loading";
}
export function unauthorized() {
  if (phase === "loading") phase = "signedOut";
}
export function malformed() {
  if (phase === "loading") phase = "error";
}
export function retry() {
  if (phase === "error") phase = "retrying";
}
export function empty() {
  if (phase === "retrying") phase = "empty";
}
export function receive() {
  if (phase === "loading") {
    phase = "first";
    pages = 1;
  }
}
export function select() {
  if (phase === "first") {
    selected = true;
    phase = "chosen";
  }
}
export function more() {
  if (phase === "chosen") {
    pages = 2;
    phase = "next";
  }
}
export function chooseAnother() {
  if (phase === "next") phase = "changed";
}
export function uncheck() {
  if (phase === "changed") {
    phase = "removed";
    selected = false;
  }
}
/** @invariant */
export const pageRequired = () => !selected || pages > 0;
/** @invariant */
export const reachExpired = () => phase !== "signedOut";
/** @invariant */
export const reachRecovery = () => phase !== "empty";
/** @invariant */
export const reachCategory = () => phase !== "removed";
/** @invariant */
export const reachModality = () => phase !== "changed";
