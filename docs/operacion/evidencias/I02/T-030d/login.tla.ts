let phase = "initial";
let challenge = false;
let authenticated = false;
export function toMalformed() {
  if (phase === "initial") {
    phase = "malformed";
  }
}
export function toShort() {
  if (phase === "initial") {
    phase = "short";
  }
}
export function toLimited() {
  if (phase === "initial") {
    phase = "limited";
  }
}
export function toAdmissionError() {
  if (phase === "initial") {
    phase = "admissionError";
  }
}
export function toAbsent() {
  if (phase === "initial") {
    phase = "absent";
  }
}
export function toWrongPassword() {
  if (phase === "initial") {
    phase = "wrongPassword";
  }
}
export function toChanged() {
  if (phase === "initial") {
    phase = "changed";
  }
}
export function toActive() {
  if (phase === "initial") {
    phase = "active";
  }
}
export function toIpShort() {
  if (phase === "initial") {
    phase = "ipShort";
  }
}
export function toIpLong() {
  if (phase === "initial") {
    phase = "ipLong";
  }
}
export function toUserLimit() {
  if (phase === "initial") {
    phase = "userLimit";
  }
}
export function toFailure() {
  if (phase === "initial") {
    phase = "failure";
  }
}
export function toSent() {
  if (phase === "initial") {
    phase = "sent";
    challenge = true;
  }
}
export function toResent() {
  if (phase === "sent") {
    phase = "resent";
  }
}
export function toRecent() {
  if (phase === "sent") {
    phase = "recent";
  }
}
export function toEarly() {
  if (phase === "sent") {
    phase = "early";
  }
}
export function toQuota() {
  if (phase === "sent") {
    phase = "quota";
  }
}
export function toDuplicate() {
  if (phase === "sent") {
    phase = "duplicate";
  }
}
export function toUnavailable() {
  if (phase === "sent") {
    phase = "unavailable";
  }
}
export function toProviderError() {
  if (phase === "sent") {
    phase = "providerError";
  }
}
export function toBadCode() {
  if (phase === "sent") {
    phase = "badCode";
  }
}
export function toExpired() {
  if (phase === "sent") {
    phase = "expired";
  }
}
export function toInvalidSelection() {
  if (phase === "sent") {
    phase = "invalidSelection";
  }
}
export function toSelect() {
  if (phase === "sent") {
    phase = "select";
  }
}
export function toIssued() {
  if (phase === "sent") {
    phase = "issued";
  }
}
export function toChosen() {
  if (phase === "select") {
    phase = "chosen";
    authenticated = true;
  }
}
export function toAccepted() {
  if (phase === "resent") {
    phase = "accepted";
    authenticated = true;
  }
}
/** @invariant */
export const consistent = () =>
  (!authenticated || challenge) &&
  (phase !== "sent" || challenge) &&
  (phase !== "chosen" || authenticated);
/** @invariant */
export const reachMalformed = () => phase !== "malformed";
/** @invariant */
export const reachShort = () => phase !== "short";
/** @invariant */
export const reachLimited = () => phase !== "limited";
/** @invariant */
export const reachAdmissionError = () => phase !== "admissionError";
/** @invariant */
export const reachAbsent = () => phase !== "absent";
/** @invariant */
export const reachWrongPassword = () => phase !== "wrongPassword";
/** @invariant */
export const reachChanged = () => phase !== "changed";
/** @invariant */
export const reachActive = () => phase !== "active";
/** @invariant */
export const reachIpShort = () => phase !== "ipShort";
/** @invariant */
export const reachIpLong = () => phase !== "ipLong";
/** @invariant */
export const reachUserLimit = () => phase !== "userLimit";
/** @invariant */
export const reachFailure = () => phase !== "failure";
/** @invariant */
export const reachSent = () => phase !== "sent";
/** @invariant */
export const reachResent = () => phase !== "resent";
/** @invariant */
export const reachRecent = () => phase !== "recent";
/** @invariant */
export const reachEarly = () => phase !== "early";
/** @invariant */
export const reachQuota = () => phase !== "quota";
/** @invariant */
export const reachDuplicate = () => phase !== "duplicate";
/** @invariant */
export const reachUnavailable = () => phase !== "unavailable";
/** @invariant */
export const reachProviderError = () => phase !== "providerError";
/** @invariant */
export const reachBadCode = () => phase !== "badCode";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachInvalidSelection = () => phase !== "invalidSelection";
/** @invariant */
export const reachSelect = () => phase !== "select";
/** @invariant */
export const reachIssued = () => phase !== "issued";
/** @invariant */
export const reachChosen = () => phase !== "chosen";
/** @invariant */
export const reachAccepted = () => phase !== "accepted";
