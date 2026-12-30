let phase = "initial";
let access = false;
let deleting = false;
export function locked() {
  if (phase === "initial") {
    phase = "locked";
  }
}
export function deny() {
  if (phase === "locked") {
    phase = "denied";
  }
}
export function unlock() {
  if (phase === "locked") {
    phase = "open";
    access = true;
  }
}
export function failure() {
  if (phase === "open") {
    phase = "failed";
    access = false;
  }
}
export function read() {
  if (phase === "open") {
    phase = "reading";
  }
}
export function late() {
  if (phase === "reading") {
    phase = "discarded";
    access = false;
  }
}
export function returnBytes() {
  if (phase === "reading") {
    phase = "retrieved";
  }
}
export function write() {
  if (phase === "retrieved") {
    phase = "written";
  }
}
export function regress() {
  if (phase === "written") {
    phase = "regressed";
    access = false;
  }
}
export function start() {
  if (phase === "open") {
    phase = "writing";
  }
}
export function purge() {
  if (phase === "writing") {
    phase = "purging";
    access = false;
    deleting = true;
  }
}
export function settle() {
  if (phase === "purging") {
    phase = "clean";
    deleting = false;
  }
}
export function expire() {
  if (phase === "open") {
    phase = "pending";
    access = false;
    deleting = true;
  }
}
export function retry() {
  if (phase === "pending") {
    phase = "purged";
    deleting = false;
  }
}
/** @invariant */
export const consistent = () =>
  (!deleting || !access) &&
  (phase !== "discarded" || !access) &&
  (phase !== "written" || access);
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachDiscarded = () => phase !== "discarded";
/** @invariant */
export const reachRegressed = () => phase !== "regressed";
/** @invariant */
export const reachClean = () => phase !== "clean";
/** @invariant */
export const reachPurged = () => phase !== "purged";
