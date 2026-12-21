let phase = "initial";
let ready = false;
let opened = false;
export function empty() {
  if (phase === "initial") {
    phase = "empty";
  }
}
export function capture() {
  if (phase === "empty") {
    phase = "saved";
    ready = true;
  }
}
export function fail() {
  if (phase === "empty") {
    phase = "failed";
  }
}
export function existing() {
  if (phase === "saved") {
    phase = "existing";
  }
}
export function deny() {
  if (phase === "saved") {
    phase = "denied";
  }
}
export function open() {
  if (phase === "saved") {
    phase = "open";
    opened = true;
  }
}
export function queue() {
  if (phase === "open") {
    phase = "queue";
  }
}
export function replace() {
  if (phase === "queue") {
    phase = "updated";
  }
}
export function lock() {
  if (phase === "updated") {
    phase = "locked";
    opened = false;
  }
}
export function remove() {
  if (phase === "locked") {
    phase = "removed";
    ready = false;
  }
}
/** @invariant */
export const consistent = () =>
  (!opened || ready) && (phase !== "removed" || !ready);
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachExisting = () => phase !== "existing";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachRemoved = () => phase !== "removed";
