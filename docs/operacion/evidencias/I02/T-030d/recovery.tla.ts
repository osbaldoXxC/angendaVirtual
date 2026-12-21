let phase = "initial";
let pending = false;
let proof = false;
let issued = false;
export function toMalformed() {
  if (phase === "initial") {
    phase = "malformed";
  }
}
export function toMissing() {
  if (phase === "initial") {
    phase = "missing";
  }
}
export function toDuplicate() {
  if (phase === "initial") {
    phase = "duplicate";
  }
}
export function toDenied() {
  if (phase === "initial") {
    phase = "denied";
  }
}
export function toUnavailable() {
  if (phase === "initial") {
    phase = "unavailable";
  }
}
export function toIncorrect() {
  if (phase === "initial") {
    phase = "incorrect";
  }
}
export function toInvalidPassword() {
  if (phase === "initial") {
    phase = "invalidPassword";
  }
}
export function toNoCredential() {
  if (phase === "initial") {
    phase = "noCredential";
  }
}
export function toChanged() {
  if (phase === "initial") {
    phase = "changed";
  }
}
export function toInvalidated() {
  if (phase === "initial") {
    phase = "invalidated";
  }
}
export function toNoHistory() {
  if (phase === "initial") {
    phase = "noHistory";
  }
}
export function toChallenge() {
  if (phase === "initial") {
    phase = "challenge";
    pending = true;
  }
}
export function toExpired() {
  if (phase === "challenge") {
    phase = "expired";
  }
}
export function toRepeated() {
  if (phase === "challenge") {
    phase = "repeated";
  }
}
export function toExisting() {
  if (phase === "challenge") {
    phase = "existing";
  }
}
export function toForeign() {
  if (phase === "challenge") {
    phase = "foreign";
  }
}
export function toEarly() {
  if (phase === "challenge") {
    phase = "early";
  }
}
export function toResend() {
  if (phase === "challenge") {
    phase = "resend";
  }
}
export function toLimit() {
  if (phase === "challenge") {
    phase = "limit";
  }
}
export function toRetry() {
  if (phase === "challenge") {
    phase = "retry";
  }
}
export function toWrong() {
  if (phase === "challenge") {
    phase = "wrong";
  }
}
export function toExhausted() {
  if (phase === "challenge") {
    phase = "exhausted";
  }
}
export function toVerified() {
  if (phase === "challenge") {
    phase = "verified";
    pending = false;
    proof = true;
  }
}
export function toTimeout() {
  if (phase === "verified") {
    phase = "timeout";
  }
}
export function toRegenerated() {
  if (phase === "verified") {
    phase = "regenerated";
    proof = false;
    issued = true;
  }
}
export function toConsumed() {
  if (phase === "regenerated") {
    phase = "consumed";
  }
}
export function toFresh() {
  if (phase === "initial") {
    phase = "fresh";
  }
}
export function toInitialized() {
  if (phase === "fresh") {
    phase = "initialized";
    issued = true;
  }
}
export function toAgain() {
  if (phase === "initialized") {
    phase = "again";
  }
}
export function toHistorical() {
  if (phase === "initialized") {
    phase = "historical";
  }
}
export function toStatus() {
  if (phase === "initialized") {
    phase = "status";
  }
}
export function toPassword() {
  if (phase === "initial") {
    phase = "password";
  }
}
export function toBadPassword() {
  if (phase === "initial") {
    phase = "badPassword";
  }
}
export function toFailedMail() {
  if (phase === "initial") {
    phase = "failedMail";
  }
}
/** @invariant */
export const consistent = () =>
  !(pending && proof) &&
  (!issued || !proof) &&
  (phase !== "verified" || proof) &&
  (phase !== "regenerated" || issued);
/** @invariant */
export const reachMalformed = () => phase !== "malformed";
/** @invariant */
export const reachMissing = () => phase !== "missing";
/** @invariant */
export const reachDuplicate = () => phase !== "duplicate";
/** @invariant */
export const reachDenied = () => phase !== "denied";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachIncorrect = () => phase !== "incorrect";
/** @invariant */
export const reachInvalidPassword = () => phase !== "invalidPassword";
/** @invariant */
export const reachNoCredential = () => phase !== "noCredential";
/** @invariant */
export const reachChanged = () => phase !== "changed";
/** @invariant */
export const reachInvalidated = () => phase !== "invalidated";
/** @invariant */
export const reachNoHistory = () => phase !== "noHistory";
/** @invariant */
export const reachChallenge = () => phase !== "challenge";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachRepeated = () => phase !== "repeated";
/** @invariant */
export const reachExisting = () => phase !== "existing";
/** @invariant */
export const reachForeign = () => phase !== "foreign";
/** @invariant */
export const reachEarly = () => phase !== "early";
/** @invariant */
export const reachResend = () => phase !== "resend";
/** @invariant */
export const reachLimit = () => phase !== "limit";
/** @invariant */
export const reachRetry = () => phase !== "retry";
/** @invariant */
export const reachWrong = () => phase !== "wrong";
/** @invariant */
export const reachExhausted = () => phase !== "exhausted";
/** @invariant */
export const reachVerified = () => phase !== "verified";
/** @invariant */
export const reachTimeout = () => phase !== "timeout";
/** @invariant */
export const reachRegenerated = () => phase !== "regenerated";
/** @invariant */
export const reachConsumed = () => phase !== "consumed";
/** @invariant */
export const reachFresh = () => phase !== "fresh";
/** @invariant */
export const reachInitialized = () => phase !== "initialized";
/** @invariant */
export const reachAgain = () => phase !== "again";
/** @invariant */
export const reachHistorical = () => phase !== "historical";
/** @invariant */
export const reachStatus = () => phase !== "status";
/** @invariant */
export const reachPassword = () => phase !== "password";
/** @invariant */
export const reachBadPassword = () => phase !== "badPassword";
/** @invariant */
export const reachFailedMail = () => phase !== "failedMail";
