let phase = "initial";
let owner = false;
let challenged = false;
export function deny() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function prepare() {
  if (phase === "initial") {
    phase = "pending";
  }
}
export function request() {
  if (phase === "initial") {
    phase = "delegated";
  }
}
export function approve() {
  if (phase === "initial") {
    phase = "online";
    owner = true;
  }
}
export function stale() {
  if (phase === "online") {
    phase = "stale";
  }
}
export function preview() {
  if (phase === "online") {
    phase = "current";
  }
}
export function failed() {
  if (phase === "current") {
    phase = "blocked";
  }
}
export function start() {
  if (phase === "current") {
    phase = "started";
    challenged = true;
  }
}
export function confirm() {
  if (phase === "started") {
    phase = "applied";
  }
}
export function reject() {
  if (phase === "started") {
    phase = "invalid";
  }
}
export function unknown() {
  if (phase === "started") {
    phase = "uncertain";
  }
}
/** @invariant */
export const consistent = () =>
  (!challenged || owner) && (phase !== "applied" || challenged);
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachPending = () => phase !== "pending";
/** @invariant */
export const reachDelegated = () => phase !== "delegated";
/** @invariant */
export const reachStale = () => phase !== "stale";
/** @invariant */
export const reachBlocked = () => phase !== "blocked";
/** @invariant */
export const reachApplied = () => phase !== "applied";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachUncertain = () => phase !== "uncertain";
