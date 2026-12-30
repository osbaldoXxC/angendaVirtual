let phase = "initial";
let refreshed = false;
export function invalidPath() {
  if (phase === "initial") {
    phase = "rejected";
  }
}
export function invalidRead() {
  if (phase === "initial") {
    phase = "unknown";
  }
}
export function conditional() {
  if (phase === "initial") {
    phase = "conditionalResult";
  }
}
export function write() {
  if (phase === "initial") {
    phase = "refused";
  }
}
export function list() {
  if (phase === "initial") {
    phase = "listed";
  }
}
export function read() {
  if (phase === "initial") {
    phase = "retrieved";
  }
}
export function parallel() {
  if (phase === "initial") {
    phase = "refreshing";
  }
}
export function renew() {
  if (phase === "refreshing") {
    phase = "ready";
    refreshed = true;
  }
}
export function deny() {
  if (phase === "refreshing") {
    phase = "expired";
  }
}
export function retryReads() {
  if (phase === "ready") {
    phase = "retried";
  }
}
/** @invariant */
export const consistent = () => phase !== "retried" || refreshed;
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachUnknown = () => phase !== "unknown";
/** @invariant */
export const reachConditionalResult = () => phase !== "conditionalResult";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachListed = () => phase !== "listed";
/** @invariant */
export const reachRetrieved = () => phase !== "retrieved";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRetried = () => phase !== "retried";
