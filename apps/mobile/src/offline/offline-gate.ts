import { assessOfflineLease } from "./policy";

export type OfflineGateDependencies = {
  /** Trusted elapsed time since the last server validation of this exact scope. */
  trustedElapsedMs(): Promise<number | null>;
  /** Device authentication; cancellation or lack of protection returns false. */
  unlockDevice(): Promise<boolean>;
  /**
   * Durably mark cleanup before deleting key, database, queue and sidecars;
   * recover unfinished cleanup before any later access, including after restart.
   */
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

  function lock() {
    epoch++;
    if (state !== "purge-required") state = "locked";
  }

  async function purgeScope(): Promise<boolean> {
    if (purge) return purge;
    epoch++;
    state = "purge-required";
    const current = Promise.resolve()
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

  async function lease() {
    try {
      return assessOfflineLease(await deps.trustedElapsedMs());
    } catch {
      return { state: "unverifiable" as const };
    }
  }

  async function authorizeLease(expectedEpoch: number): Promise<boolean> {
    const result = await lease();
    if (epoch !== expectedEpoch || state === "purge-required") return false;
    if (result.state === "expired") {
      await purgeScope();
      return false;
    }
    if (result.state !== "valid") {
      lock();
      return false;
    }
    return true;
  }

  return {
    /** Call synchronously when the app loses foreground visibility. */
    lock,
    getState: () => state,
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
        bytes = await readAuthenticatedBytes();
      } catch {
        lock();
        return null;
      }
      if (!(bytes instanceof Uint8Array)) {
        lock();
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
        await writeAuthenticatedBytes();
      } catch {
        lock();
        return false;
      }
      return (await authorizeLease(turn)) && epoch === turn && state === "open";
    },
  };
}
