let phase = "initial";
let admitted = false;
let voice = false;
export function toInvalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function toUnauthorized() {
  if (phase === "initial") {
    phase = "unauthorized";
  }
}
export function toHidden() {
  if (phase === "initial") {
    phase = "hidden";
  }
}
export function toSaturated() {
  if (phase === "initial") {
    phase = "saturated";
  }
}
export function toFailed() {
  if (phase === "initial") {
    phase = "failed";
  }
}
export function toUnavailable() {
  if (phase === "initial") {
    phase = "unavailable";
  }
}
export function toAdmitted() {
  if (phase === "initial") {
    phase = "admitted";
    admitted = true;
  }
}
export function toWaiting() {
  if (phase === "admitted") {
    phase = "waiting";
  }
}
export function toRunning() {
  if (phase === "admitted") {
    phase = "running";
  }
}
export function toCancelled() {
  if (phase === "admitted") {
    phase = "cancelled";
  }
}
export function toPending() {
  if (phase === "admitted") {
    phase = "pending";
  }
}
export function toRefused() {
  if (phase === "admitted") {
    phase = "refused";
  }
}
export function toUnknown() {
  if (phase === "admitted") {
    phase = "unknown";
  }
}
export function toRated() {
  if (phase === "admitted") {
    phase = "rated";
  }
}
export function toBadRating() {
  if (phase === "admitted") {
    phase = "badRating";
  }
}
export function toClicked() {
  if (phase === "admitted") {
    phase = "clicked";
  }
}
export function toConfigured() {
  if (phase === "initial") {
    phase = "configured";
    voice = true;
  }
}
export function toWrongType() {
  if (phase === "configured") {
    phase = "wrongType";
  }
}
export function toTooShort() {
  if (phase === "configured") {
    phase = "tooShort";
  }
}
export function toBadRevision() {
  if (phase === "configured") {
    phase = "badRevision";
  }
}
export function toAudio() {
  if (phase === "configured") {
    phase = "audio";
  }
}
export function toBadAudio() {
  if (phase === "configured") {
    phase = "badAudio";
  }
}
export function toPrepare() {
  if (phase === "configured") {
    phase = "prepare";
  }
}
export function toClick() {
  if (phase === "configured") {
    phase = "click";
  }
}
export function toRevoke() {
  if (phase === "configured") {
    phase = "revoke";
  }
}
export function toInvalidRevoke() {
  if (phase === "configured") {
    phase = "invalidRevoke";
  }
}
export function toOffline() {
  if (phase === "configured") {
    phase = "offline";
  }
}
/** @invariant */
export const consistent = () =>
  !(voice && admitted) &&
  (phase !== "audio" || voice) &&
  (phase !== "waiting" || admitted);
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachUnauthorized = () => phase !== "unauthorized";
/** @invariant */
export const reachHidden = () => phase !== "hidden";
/** @invariant */
export const reachSaturated = () => phase !== "saturated";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachAdmitted = () => phase !== "admitted";
/** @invariant */
export const reachWaiting = () => phase !== "waiting";
/** @invariant */
export const reachRunning = () => phase !== "running";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachPending = () => phase !== "pending";
/** @invariant */
export const reachRefused = () => phase !== "refused";
/** @invariant */
export const reachUnknown = () => phase !== "unknown";
/** @invariant */
export const reachRated = () => phase !== "rated";
/** @invariant */
export const reachBadRating = () => phase !== "badRating";
/** @invariant */
export const reachClicked = () => phase !== "clicked";
/** @invariant */
export const reachConfigured = () => phase !== "configured";
/** @invariant */
export const reachWrongType = () => phase !== "wrongType";
/** @invariant */
export const reachTooShort = () => phase !== "tooShort";
/** @invariant */
export const reachBadRevision = () => phase !== "badRevision";
/** @invariant */
export const reachAudio = () => phase !== "audio";
/** @invariant */
export const reachBadAudio = () => phase !== "badAudio";
/** @invariant */
export const reachPrepare = () => phase !== "prepare";
/** @invariant */
export const reachClick = () => phase !== "click";
/** @invariant */
export const reachRevoke = () => phase !== "revoke";
/** @invariant */
export const reachInvalidRevoke = () => phase !== "invalidRevoke";
/** @invariant */
export const reachOffline = () => phase !== "offline";
