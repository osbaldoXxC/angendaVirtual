import { createOfflineLifecycle } from './offline-lifecycle.mjs';
import { createPrivacyController } from './privacy-controller.mjs';

// In-memory coordination only. The host still enforces session, scope, integrity
// and atomic access to storage, and must synchronously hide the sensitive view.
export function createOfflinePrivacy({ appState, authenticate, clock, purge, onVisibilityChange }) {
  if (typeof onVisibilityChange !== 'function') throw new TypeError('visibility adapter required');
  let generation = 0;
  let visible = false;
  let disposed = false;
  let pending = false;
  let privacy;

  function hide() {
    generation += 1;
    visible = false;
    onVisibilityChange(false);
  }

  const lifecycle = createOfflineLifecycle({ clock, purge, lock() {
    // Hide even if the privacy adapter fails.
    try { hide(); } finally { privacy?.lock(); }
  } });
  const observedAppState = {
    get currentState() { return appState.currentState; },
    addEventListener(name, callback) {
      return appState.addEventListener(name, (state) => {
        if (state !== 'active') lifecycle.background();
        callback(state);
      });
    },
  };
  privacy = createPrivacyController({
    appState: observedAppState,
    authenticate,
    // The controller's true only means device authentication succeeded.
    onVisibilityChange(value) { if (!value) hide(); },
  });

  return Object.freeze({
    mayReveal: () => !disposed && visible && privacy.mayReveal(),
    async unlock() {
      if (disposed || pending || visible) return false;
      pending = true;
      const started = generation;
      try {
        if (!await privacy.unlock() || disposed || generation !== started) return false;
        const deadline = await lifecycle.check();
        if (disposed || generation !== started || !privacy.mayReveal() || deadline.status !== 'within-limit') {
          privacy.lock();
          return false;
        }
        visible = true;
        try { onVisibilityChange(true); } catch { privacy.lock(); return false; }
        return visible && privacy.mayReveal();
      } finally { pending = false; }
    },
    // Call before each read/sync; this observation is not authorization and
    // cannot make a subsequent asynchronous storage operation atomic.
    async check() {
      const started = generation;
      const deadline = await lifecycle.check();
      return !disposed && started === generation && visible && privacy.mayReveal()
        && deadline.status === 'within-limit';
    },
    background: () => lifecycle.background(),
    logout: () => lifecycle.logout(),
    revoke: () => lifecycle.revoke(),
    retryPurge: () => lifecycle.retryPurge(),
    dispose() {
      if (disposed) return;
      disposed = true;
      privacy.dispose();
    },
  });
}
