/**
 * Pure lifecycle gate. The native caller must hide sensitive UI on every
 * non-active transition and use the OS authentication result for completion.
 * This gate does not authenticate a user or validate a server session.
 */
export function createPrivacyGate() {
  let active = false;
  let unlocked = false;
  let pending = null;

  return Object.freeze({
    setAppState(state) {
      active = state === 'active';
      if (!active) {
        unlocked = false;
        pending = null;
      }
    },
    beginUnlock() {
      if (!active || unlocked) return null;
      pending = Object.freeze({});
      return pending;
    },
    completeUnlock(challenge, verified) {
      if (!active || pending === null || challenge !== pending) return false;
      pending = null;
      unlocked = verified === true;
      return unlocked;
    },
    lock() {
      unlocked = false;
      pending = null;
    },
    mayReveal() {
      return active && unlocked;
    },
  });
}
