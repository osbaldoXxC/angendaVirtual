let phase = "initial";
let discarded = false;
let confirmed = false;
export function list() {
  if (phase === "initial") phase = "listing";
}
export function rejectList() {
  if (phase === "listing") phase = "listError";
}
export function page() {
  if (phase === "listing") phase = "page";
}
export function more() {
  if (phase === "page") phase = "loaded";
}
export function open() {
  if (phase === "loaded") phase = "opening";
}
export function rejectDetail() {
  if (phase === "opening") phase = "detailError";
}
export function detail() {
  if (phase === "opening") phase = "shown";
}
export function inspect() {
  if (phase === "shown") phase = "checking";
}
export function outdated() {
  if (phase === "checking") phase = "unsafe";
}
export function advisory() {
  if (phase === "checking") phase = "inspected";
}
export function close() {
  if (phase === "inspected") phase = "closed";
}
export function discard() {
  if (phase === "shown") phase = "warning";
}
export function back() {
  if (phase === "warning") phase = "kept";
}
export function confirm() {
  if (phase === "warning") {
    confirmed = true;
    phase = "sending";
  }
}
export function uncertain() {
  if (phase === "sending") phase = "uncertain";
}
export function conflict() {
  if (phase === "sending") phase = "changed";
}
export function retry() {
  if (phase === "uncertain") {
    discarded = true;
    phase = "removed";
  }
}
/** @invariant */
export const consent = () => !discarded || confirmed;
/** @invariant */
export const readOnly = () => phase !== "inspected" || !confirmed;
/** @invariant */
export const reachList = () => phase !== "listError";
/** @invariant */
export const reachDetail = () => phase !== "detailError";
/** @invariant */
export const reachOutdated = () => phase !== "unsafe";
/** @invariant */
export const reachInspect = () => phase !== "closed";
/** @invariant */
export const reachBack = () => phase !== "kept";
/** @invariant */
export const reachConflict = () => phase !== "changed";
/** @invariant */
export const reachRetry = () => phase !== "removed";
