let phase = "initial";
let detail = false;
export function month() {
  if (phase === "initial") {
    phase = "monthView";
  }
}
export function next() {
  if (phase === "monthView") {
    phase = "march";
  }
}
export function week() {
  if (phase === "march") {
    phase = "weekView";
  }
}
export function previous() {
  if (phase === "weekView") {
    phase = "earlier";
  }
}
export function today() {
  if (phase === "earlier") {
    phase = "current";
  }
}
export function day() {
  if (phase === "current") {
    phase = "single";
  }
}
export function forward() {
  if (phase === "single") {
    phase = "tomorrow";
  }
}
export function pick() {
  if (phase === "monthView") {
    phase = "chosen";
  }
}
export function openTimed() {
  if (phase === "chosen") {
    phase = "opened";
  }
}
export function openCivil() {
  if (phase === "chosen") {
    phase = "civil";
    detail = true;
  }
}
export function lock() {
  if (phase === "civil") {
    phase = "pending";
  }
}
export function dismiss() {
  if (phase === "pending") {
    phase = "closed";
    detail = false;
  }
}
export function more() {
  if (phase === "initial") {
    phase = "partial";
  }
}
export function empty() {
  if (phase === "initial") {
    phase = "emptyView";
  }
}
export function load() {
  if (phase === "initial") {
    phase = "loading";
  }
}
export function retry() {
  if (phase === "initial") {
    phase = "failed";
  }
}
/** @invariant */
export const consistent = () =>
  detail === (phase === "civil" || phase === "pending");
/** @invariant */
export const reachTomorrow = () => phase !== "tomorrow";
/** @invariant */
export const reachOpened = () => phase !== "opened";
/** @invariant */
export const reachClosed = () => phase !== "closed";
/** @invariant */
export const reachPartial = () => phase !== "partial";
/** @invariant */
export const reachEmptyView = () => phase !== "emptyView";
/** @invariant */
export const reachLoading = () => phase !== "loading";
/** @invariant */
export const reachFailed = () => phase !== "failed";
