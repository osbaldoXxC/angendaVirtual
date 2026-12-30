let phase = "initial";
let signed = false;
let hasDetail = false;
export function offline() {
  if (phase === "initial") {
    phase = "offlineState";
  }
}
export function retry() {
  if (phase === "offlineState") {
    phase = "restored";
    signed = true;
  }
}
export function manual() {
  if (phase === "offlineState") {
    phase = "manualLogin";
  }
}
export function login() {
  if (phase === "initial") {
    phase = "form";
  }
}
export function register() {
  if (phase === "form") {
    phase = "signup";
  }
}
export function returnLogin() {
  if (phase === "signup") {
    phase = "back";
  }
}
export function invalidLogin() {
  if (phase === "form") {
    phase = "rejected";
  }
}
export function start() {
  if (phase === "form") {
    phase = "challenge";
  }
}
export function resend() {
  if (phase === "challenge") {
    phase = "resent";
  }
}
export function cancel() {
  if (phase === "challenge") {
    phase = "cancelled";
  }
}
export function invalidCode() {
  if (phase === "challenge") {
    phase = "wrong";
  }
}
export function select() {
  if (phase === "challenge") {
    phase = "choice";
  }
}
export function verify() {
  if (phase === "choice") {
    phase = "authenticated";
    signed = true;
  }
}
export function listFail() {
  if (phase === "initial") {
    phase = "error";
    signed = true;
  }
}
export function reload() {
  if (phase === "error") {
    phase = "loaded";
  }
}
export function expire() {
  if (phase === "initial") {
    phase = "expired";
  }
}
export function session() {
  if (phase === "initial") {
    phase = "ready";
    signed = true;
  }
}
export function more() {
  if (phase === "ready") {
    phase = "paged";
  }
}
export function logout() {
  if (phase === "ready") {
    phase = "out";
    signed = false;
  }
}
export function hide() {
  if (phase === "ready") {
    phase = "checking";
    signed = false;
  }
}
export function visible() {
  if (phase === "checking") {
    phase = "resumed";
    signed = true;
  }
}
export function assistant() {
  if (phase === "ready") {
    phase = "conversation";
  }
}
export function dismiss() {
  if (phase === "conversation") {
    phase = "dismissed";
  }
}
export function invalidId() {
  if (phase === "ready") {
    phase = "invalid";
  }
}
export function badDetail() {
  if (phase === "ready") {
    phase = "failed";
  }
}
export function open() {
  if (phase === "ready") {
    phase = "detail";
    hasDetail = true;
  }
}
export function revalidate() {
  if (phase === "detail") {
    phase = "cached";
  }
}
export function mismatch() {
  if (phase === "detail") {
    phase = "mismatched";
    hasDetail = false;
  }
}
export function scopeLost() {
  if (phase === "detail") {
    phase = "lost";
    hasDetail = false;
  }
}
export function edit() {
  if (phase === "detail") {
    phase = "editor";
  }
}
export function closeEditor() {
  if (phase === "editor") {
    phase = "closed";
  }
}
export function changed() {
  if (phase === "editor") {
    phase = "updated";
    hasDetail = false;
  }
}
export function panel() {
  if (phase === "detail") {
    phase = "panelOpen";
  }
}
export function closePanel() {
  if (phase === "panelOpen") {
    phase = "panelClosed";
  }
}
export function completePanel() {
  if (phase === "panelOpen") {
    phase = "committed";
    hasDetail = false;
  }
}
export function refreshChild() {
  if (phase === "detail") {
    phase = "refreshed";
    hasDetail = false;
  }
}
export function expireChild() {
  if (phase === "detail") {
    phase = "invalidated";
    hasDetail = false;
    signed = false;
  }
}
export function revoke() {
  if (phase === "detail") {
    phase = "revoked";
  }
}
/** @invariant */
export const consistent = () =>
  (!hasDetail || signed) && (phase !== "out" || !signed);
/** @invariant */
export const reachRestored = () => phase !== "restored";
/** @invariant */
export const reachManualLogin = () => phase !== "manualLogin";
/** @invariant */
export const reachBack = () => phase !== "back";
/** @invariant */
export const reachRejected = () => phase !== "rejected";
/** @invariant */
export const reachResent = () => phase !== "resent";
/** @invariant */
export const reachCancelled = () => phase !== "cancelled";
/** @invariant */
export const reachWrong = () => phase !== "wrong";
/** @invariant */
export const reachAuthenticated = () => phase !== "authenticated";
/** @invariant */
export const reachLoaded = () => phase !== "loaded";
/** @invariant */
export const reachExpired = () => phase !== "expired";
/** @invariant */
export const reachPaged = () => phase !== "paged";
/** @invariant */
export const reachOut = () => phase !== "out";
/** @invariant */
export const reachResumed = () => phase !== "resumed";
/** @invariant */
export const reachDismissed = () => phase !== "dismissed";
/** @invariant */
export const reachInvalid = () => phase !== "invalid";
/** @invariant */
export const reachFailed = () => phase !== "failed";
/** @invariant */
export const reachCached = () => phase !== "cached";
/** @invariant */
export const reachMismatched = () => phase !== "mismatched";
/** @invariant */
export const reachLost = () => phase !== "lost";
/** @invariant */
export const reachClosed = () => phase !== "closed";
/** @invariant */
export const reachUpdated = () => phase !== "updated";
/** @invariant */
export const reachPanelClosed = () => phase !== "panelClosed";
/** @invariant */
export const reachCommitted = () => phase !== "committed";
/** @invariant */
export const reachRefreshed = () => phase !== "refreshed";
/** @invariant */
export const reachInvalidated = () => phase !== "invalidated";
/** @invariant */
export const reachRevoked = () => phase !== "revoked";
export function restoreDeleted() {
  if (phase === "detail") {
    phase = "listUpdated";
  }
}
/** @invariant */
export const reachListUpdated = () => phase !== "listUpdated";
