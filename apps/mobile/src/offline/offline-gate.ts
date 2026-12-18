import { assessOfflineLease, type LeaseAssessment } from "./policy";

export type OfflineGateDependencies = {
  /** Trusted elapsed time since the last server validation of this exact scope. */
  trustedElapsedMs(): Promise<number | null>;
  /** Device authentication; cancellation or lack of protection returns false. */
  unlockDevice(): Promise<boolean>;
  /**
   * Durably record that cleanup is required. The adapter must recover this
   * marker before any later access, including after restart.
   */
  markPurgeRequired(): Promise<void>;
  /** Delete the key, database, queue and sidecars before clearing the marker. */
  purgeScope(): Promise<void>;
};

/**
 * Runtime guard for a future native encrypted store. No trusted clock, durable
 * purge ledger or encrypted persistence implementation is supplied here.
 * Callers must not treat this guard alone as offline storage authorization.
 */
export function createOfflineGate(deps: OfflineGateDependencies) {
  let state: "locked" | "open" | "purge-required" = "locked";
  let epoch = 0;
  let purge: Promise<boolean> | null = null;
  const storageOperations = new Set<Promise<unknown>>();
  let lastTrustedElapsedMs = 0;
  let clockRegressed = false;

  function lock() {
    epoch++;
    if (state !== "purge-required") state = "locked";
  }

  async function purgeScope(): Promise<boolean> {
    if (purge) return purge;
    epoch++;
    state = "purge-required";
    const current = Promise.resolve()
      .then(() => deps.markPurgeRequired())
      // A late storage write must settle before deletion can be reported complete.
      .then(() => Promise.allSettled(storageOperations))
      .then(() => deps.purgeScope())
      .then(
        () => {
          state = "locked";
          return true;
        },
        () => false,
      )
      .finally(() => {
        if (purge === current) purge = null;
      });
    purge = current;
    return current;
  }

  async function elapsedTime(): Promise<number | null> {
    try {
      return await deps.trustedElapsedMs();
    } catch {
      return null;
    }
  }

  async function checkLease(expectedEpoch: number): Promise<LeaseAssessment> {
    const elapsed = await elapsedTime();
    const unverifiable = { state: "unverifiable" } as const;
    if (epoch !== expectedEpoch || state === "purge-required" || clockRegressed)
      return unverifiable;
    const result = assessOfflineLease(elapsed);
    if (result.state === "expired") {
      await purgeScope();
      return result;
    }
    if (result.state !== "valid" || elapsed === null) {
      lock();
      return unverifiable;
    }
    if (elapsed < lastTrustedElapsedMs) {
      clockRegressed = true;
      lock();
      return unverifiable;
    }
    lastTrustedElapsedMs = elapsed;
    return result;
  }

  async function authorizeLease(expectedEpoch: number): Promise<boolean> {
    return (await checkLease(expectedEpoch)).state === "valid";
  }

  function runStorageOperation<T>(
    turn: number,
    operation: () => Promise<T>,
  ): Promise<T> {
    const current = Promise.resolve().then(() => {
      if (epoch !== turn || state !== "open") throw new Error("Offline locked");
      return operation();
    });
    storageOperations.add(current);
    return current.finally(() => {
      storageOperations.delete(current);
    });
  }

  return {
    /** Call synchronously when the app loses foreground visibility. */
    lock,
    getState: () => state,
    /** Foreground expiry/warnings check; it never unlocks the encrypted store. */
    checkLease: () => checkLease(epoch),
    /** Call for confirmed logout, observed revocation or expiry. */
    purgeScope,
    async unlock(): Promise<boolean> {
      if (state === "purge-required") return false;
      lock();
      const turn = epoch;
      if (!(await authorizeLease(turn))) return false;
      try {
        if (!(await deps.unlockDevice()) || epoch !== turn) return false;
      } catch {
        return false;
      }
      if (!(await authorizeLease(turn)) || epoch !== turn) return false;
      state = "open";
      return true;
    },
    /**
     * Reads only. The adapter must authenticate ciphertext and scope before
     * returning bytes; decrypted copies already handed to UI must be cleared
     * separately on background/logout/context changes.
     */
    async read(
      readAuthenticatedBytes: () => Promise<Uint8Array>,
    ): Promise<Uint8Array | null> {
      if (state !== "open") return null;
      const turn = epoch;
      if (!(await authorizeLease(turn)) || state !== "open") return null;
      let bytes: Uint8Array;
      try {
        bytes = await runStorageOperation(turn, readAuthenticatedBytes);
      } catch {
        if (epoch === turn) lock();
        return null;
      }
      if (!(bytes instanceof Uint8Array)) {
        if (epoch === turn) lock();
        return null;
      }
      if (!(await authorizeLease(turn)) || epoch !== turn || state !== "open") {
        bytes.fill(0);
        return null;
      }
      return bytes;
    },
    /** A guarded write still requires authenticated storage and durable purge. */
    async write(
      writeAuthenticatedBytes: () => Promise<void>,
    ): Promise<boolean> {
      if (state !== "open") return false;
      const turn = epoch;
      if (!(await authorizeLease(turn)) || state !== "open") return false;
      try {
        await runStorageOperation(turn, writeAuthenticatedBytes);
      } catch {
        if (epoch === turn) lock();
        return false;
      }
      return (await authorizeLease(turn)) && epoch === turn && state === "open";
    },
  };
}
