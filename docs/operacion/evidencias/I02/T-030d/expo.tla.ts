let phase = "initial";
let ticket = false;
export function toMisconfigured() {
  if (phase === "initial") {
    phase = "misconfigured";
  }
}
export function toInvalid() {
  if (phase === "initial") {
    phase = "invalid";
  }
}
export function toRejected() {
  if (phase === "initial") {
    phase = "rejected";
  }
}
export function toServer() {
  if (phase === "initial") {
    phase = "server";
  }
}
export function toNetwork() {
  if (phase === "initial") {
    phase = "network";
  }
}
export function toLarge() {
  if (phase === "initial") {
    phase = "large";
  }
}
export function toMalformed() {
  if (phase === "initial") {
    phase = "malformed";
  }
}
export function toNoBody() {
  if (phase === "initial") {
    phase = "noBody";
  }
}
export function toNoTicket() {
  if (phase === "initial") {
    phase = "noTicket";
  }
}
export function toBadTicket() {
  if (phase === "initial") {
    phase = "badTicket";
  }
}
export function toError() {
  if (phase === "initial") {
    phase = "error";
  }
}
export function toAccepted() {
  if (phase === "initial") {
    phase = "accepted";
    ticket = true;
  }
}
export function toOk() {
  if (phase === "accepted") {
    phase = "ok";
  }
}
export function toPending() {
  if (phase === "accepted") {
    phase = "pending";
  }
}
export function toInvalidReceipt() {
  if (phase === "accepted") {
    phase = "invalidReceipt";
  }
}
export function toUnknown() {
  if (phase === "accepted") {
    phase = "unknown";
  }
}
export function toLost() {
  if (phase === "accepted") {
    phase = "lost";
  }
}
export function toMalformedReceipt() {
  if (phase === "accepted") {
    phase = "malformedReceipt";
  }
}
export function toRetryDenied() {
  if (phase === "accepted") {
    phase = "retryDenied";
  }
}
/** @invariant */
export const consistent = () =>
  (phase !== "pending" && phase !== "ok" && phase !== "accepted") || ticket;
/** @invariant */
export const reachMisconfigured = () => phase !== "misconfigured";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachServer = () => phase !== "server";
/** @invariant */
export const reachNetwork = () => phase !== "network";
/** @invariant */
export const reachLarge = () => phase !== "large";
/** @invariant */
export const reachMalformed = () => phase !== "malformed";
/** @invariant */
export const reachNoBody = () => phase !== "noBody";
/** @invariant */
export const reachNoTicket = () => phase !== "noTicket";
/** @invariant */
export const reachBadTicket = () => phase !== "badTicket";
/** @invariant */
export const reachError = () => phase !== "error";
/** @invariant */
export const reachAccepted = () => phase !== "accepted";
/** @invariant */
export const reachOk = () => phase !== "ok";
/** @invariant */
export const reachPending = () => phase !== "pending";
/** @invariant */
export const reachInvalidReceipt = () => phase !== "invalidReceipt";
/** @invariant */
export const reachUnknown = () => phase !== "unknown";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachMalformedReceipt = () => phase !== "malformedReceipt";
/** @invariant */
export const reachRetryDenied = () => phase !== "retryDenied";
