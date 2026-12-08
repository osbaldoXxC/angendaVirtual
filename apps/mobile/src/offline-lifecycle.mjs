import { offlineDeadline } from './offline-deadline.mjs';

// This coordinator never grants access. The host must enforce its own access
// gate and call check before every read or sync, including after suspension.
export function createOfflineLifecycle({ clock, lock, purge }) {
  if (typeof clock !== 'function' || typeof lock !== 'function' || typeof purge !== 'function') {
    throw new TypeError('clock, lock and purge adapters are required');
  }

  let generation = 0;
  let terminal = false;
  let purged = false;
  let purgeInFlight;

  function block(reason) {
    generation += 1;
    try {
      // The host must synchronously hide and block sensitive views and access.
      lock(reason);
      return true;
    } catch {
      return false;
    }
  }

  async function remove(reason) {
    if (purged) return true;
    if (!purgeInFlight) {
      purgeInFlight = Promise.resolve().then(() => purge(reason)).then(
        (result) => { purged = result === true; return purged; },
        () => false,
      ).finally(() => { purgeInFlight = undefined; });
    }
    return purgeInFlight;
  }

  async function terminate(reason) {
    terminal = true;
    const locked = block(reason);
    const removed = await remove(reason);
    return { status: removed && locked ? 'purged' : 'blocked', reason };
  }

  async function check() {
    if (terminal) return { status: 'blocked', reason: 'terminal' };
    const started = generation;
    let elapsed;
    try {
      elapsed = await clock();
    } catch {
      elapsed = undefined;
    }
    if (terminal || started !== generation) return { status: 'blocked', reason: 'interrupted' };
    const deadline = offlineDeadline(elapsed);
    if (deadline.status === 'expired') return terminate('expired');
    if (deadline.status === 'unverifiable') {
      block('clock-unverifiable');
      return { status: 'blocked', reason: 'clock-unverifiable' };
    }
    // This is only a deadline observation, never permission to read or sync.
    return deadline;
  }

  return {
    check,
    disconnect: check,
    background() {
      const locked = block('background');
      return { status: 'blocked', reason: locked ? 'background' : 'lock-failed' };
    },
    logout: () => terminate('logout'),
    revoke: () => terminate('revoked'),
    retryPurge: () => terminal ? terminate('retry') : Promise.resolve({ status: 'blocked', reason: 'not-terminal' }),
  };
}
