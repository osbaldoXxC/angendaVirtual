import { createPrivacyGate } from './privacy-gate.mjs';

/**
 * Bridges an AppState-shaped source and a trusted OS authentication adapter.
 * onVisibilityChange must synchronously hide sensitive UI when passed false.
 * This controller does not establish a session or authorize offline data.
 */
export function createPrivacyController({ appState, authenticate, onVisibilityChange }) {
  const gate = createPrivacyGate();
  let disposed = false;
  let inFlight = null;
  let receivedEvent = false;
  let generation = 0;

  // Hide before subscribing or reading the potentially unknown initial state.
  onVisibilityChange(false);

  function handleState(state) {
    if (disposed) return;
    receivedEvent = true;
    gate.setAppState(state);
    if (state !== 'active') generation += 1;
    if (!gate.mayReveal()) onVisibilityChange(false);
  }

  const subscription = appState.addEventListener('change', handleState);
  // Do not overwrite an event delivered synchronously during subscription.
  if (!receivedEvent) handleState(appState.currentState);

  return Object.freeze({
    mayReveal: () => !disposed && gate.mayReveal(),
    unlock() {
      if (disposed || inFlight || gate.mayReveal()) return Promise.resolve(false);
      const challenge = gate.beginUnlock();
      if (!challenge) return Promise.resolve(false);
      const attemptGeneration = generation;

      // Deferring invocation also prevents a synchronous adapter from racing
      // assignment of inFlight. Only literal true represents verified success.
      inFlight = Promise.resolve().then(() => (
        !disposed && generation === attemptGeneration ? authenticate() : false
      )).then(
        (verified) => {
          const revealed = !disposed && gate.completeUnlock(challenge, verified === true);
          if (revealed) onVisibilityChange(true);
          return revealed;
        },
        () => {
          gate.completeUnlock(challenge, false);
          return false;
        },
      ).finally(() => { inFlight = null; });
      return inFlight;
    },
    lock() {
      if (disposed) return;
      generation += 1;
      gate.lock();
      onVisibilityChange(false);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      generation += 1;
      gate.lock();
      onVisibilityChange(false);
      subscription.remove();
    },
  });
}
