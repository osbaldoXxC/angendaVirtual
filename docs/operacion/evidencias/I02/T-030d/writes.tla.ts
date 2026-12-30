let phase = "initial";
let allowed = false;
let submitted = false;
export function preflight() {
  if (phase === "initial") {
    phase = "ready";
    allowed = true;
  }
}
export function omitCsrf() {
  if (phase === "ready") {
    phase = "forbidden";
  }
}
export function sendText() {
  if (phase === "ready") {
    phase = "unsupported";
  }
}
export function omitCookie() {
  if (phase === "ready") {
    phase = "anonymous";
  }
}
export function unknownProperty() {
  if (phase === "ready") {
    phase = "invalid";
    submitted = true;
  }
}
/** @invariant */
export const consistent = () =>
  (!submitted || allowed) && (phase !== "forbidden" || !submitted);
/** @invariant */
export const reachForbidden = () => phase !== "forbidden";
/** @invariant */
export const reachUnsupported = () => phase !== "unsupported";
/** @invariant */
export const reachAnonymous = () => phase !== "anonymous";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
