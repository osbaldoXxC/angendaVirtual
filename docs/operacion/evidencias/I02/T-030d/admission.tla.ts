let phase = "initial";
let events = 0;
export function toBadPolicy() {
  if (phase === "initial") {
    phase = "badPolicy";
  }
}
export function toMalformed() {
  if (phase === "initial") {
    phase = "malformed";
  }
}
export function toOffline() {
  if (phase === "initial") {
    phase = "offline";
  }
}
export function toUnavailable() {
  if (phase === "initial") {
    phase = "unavailable";
  }
}
export function toSaturated() {
  if (phase === "initial") {
    phase = "saturated";
  }
}
export function toAdmitted() {
  if (phase === "initial") {
    phase = "admitted";
    events = 3;
  }
}
export function toDuplicate() {
  if (phase === "admitted") {
    phase = "duplicate";
  }
}
export function toChanged() {
  if (phase === "admitted") {
    phase = "changed";
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "duplicate" && phase !== "changed") || events === 3;
/** @invariant */
export const reachBadPolicy = () => phase !== "badPolicy";
/** @invariant */
export const reachMalformed = () => phase !== "malformed";
/** @invariant */
export const reachOffline = () => phase !== "offline";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachSaturated = () => phase !== "saturated";
/** @invariant */
export const reachAdmitted = () => phase !== "admitted";
/** @invariant */
export const reachDuplicate = () => phase !== "duplicate";
/** @invariant */
export const reachChanged = () => phase !== "changed";
