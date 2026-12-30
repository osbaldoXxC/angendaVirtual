import { requireOptionalNativeModule } from "expo";
import { AppState, Platform } from "react-native";

type Scope = {
  origin: string;
  actorId: string;
  ownerId: string;
  sessionId: string;
};
type Sample = {
  source: string;
  processToken: string;
  bootCount: number | null;
  elapsedMs: number;
};
type NativeClock = { sample(): Promise<unknown> };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function normalizeScope(scope: Scope): Scope | null {
  try {
    const url = new URL(scope.origin);
    if (
      url.protocol !== "https:" ||
      url.origin !== scope.origin ||
      url.username ||
      url.password ||
      ![scope.actorId, scope.ownerId, scope.sessionId].every((x) =>
        uuid.test(x),
      )
    )
      return null;
    return {
      origin: url.origin,
      actorId: scope.actorId.toLowerCase(),
      ownerId: scope.ownerId.toLowerCase(),
      sessionId: scope.sessionId.toLowerCase(),
    };
  } catch {
    return null;
  }
}
function sameScope(a: Scope, b: Scope): boolean {
  return (
    a.origin === b.origin &&
    a.actorId === b.actorId &&
    a.ownerId === b.ownerId &&
    a.sessionId === b.sessionId
  );
}
function isSample(value: unknown): value is Sample {
  if (!value || typeof value !== "object") return false;
  const s = value as Sample;
  return (
    typeof s.processToken === "string" &&
    uuid.test(s.processToken) &&
    Number.isSafeInteger(s.elapsedMs) &&
    s.elapsedMs >= 0 &&
    ((Platform.OS === "android" &&
      s.source === "android.elapsedRealtime.bootCount" &&
      Number.isSafeInteger(s.bootCount) &&
      (s.bootCount as number) >= 0) ||
      (Platform.OS === "ios" &&
        s.source === "ios.machContinuousTime.processOnly" &&
        s.bootCount === null))
  );
}
function continuous(a: Sample, b: Sample): boolean {
  return (
    a.source === b.source &&
    a.processToken === b.processToken &&
    a.bootCount === b.bootCount &&
    b.elapsedMs >= a.elapsedMs
  );
}

/**
 * Isolated process-local candidate. validateOnline must be supplied by a
 * trusted integration that actually revalidates the exact authenticated
 * server origin, session, actor and owner. This module cannot attest that a
 * callback or a compromised device is honest. Unlock is not validation.
 * No sample, token or scope is persisted, logged, or sent to a server here.
 */
export function createMonotonicClockCandidate(scopeInput: Scope) {
  const scope = normalizeScope(scopeInput);
  let native: NativeClock | null = null;
  try {
    if (scope && (Platform.OS === "android" || Platform.OS === "ios"))
      native = requireOptionalNativeModule<NativeClock>(
        "AgendaMonotonicCandidate",
      );
  } catch {
    native = null;
  }
  let anchor: Sample | null = null;
  let generation = 0;
  let validating = false;
  let disposed = false;
  const subscription = AppState.addEventListener("change", (state) => {
    if (state !== "active") {
      generation++;
      anchor = null;
    }
  });
  async function sample(): Promise<Sample | null> {
    try {
      if (!native || AppState.currentState !== "active") return null;
      const value = await native.sample();
      return AppState.currentState === "active" && isSample(value)
        ? value
        : null;
    } catch {
      return null;
    }
  }
  return {
    /** Call on logout, scope/session change, observed revocation or teardown. */
    invalidate() {
      generation++;
      anchor = null;
    },
    dispose() {
      disposed = true;
      generation++;
      anchor = null;
      subscription.remove();
    },
    /** Capture before the authenticated read so network latency never extends a lease. */
    async validateOnline(
      revalidateExactScope: () => Promise<Scope | null>,
    ): Promise<boolean> {
      if (
        !scope ||
        disposed ||
        validating ||
        typeof revalidateExactScope !== "function"
      )
        return false;
      validating = true;
      anchor = null;
      const turn = ++generation;
      try {
        const before = await sample();
        if (!before || generation !== turn) return false;
        const evidence = await revalidateExactScope();
        if (!evidence || generation !== turn) return false;
        const normalized = normalizeScope(evidence);
        if (!normalized || !sameScope(scope, normalized)) return false;
        const after = await sample();
        if (!after || generation !== turn || !continuous(before, after))
          return false;
        anchor = before;
        return true;
      } catch {
        return false;
      } finally {
        validating = false;
      }
    },
    /** Compatible with the gate's trustedElapsedMs dependency; null fails closed. */
    async trustedElapsedMs(): Promise<number | null> {
      const saved = anchor;
      const turn = generation;
      if (!saved || !scope || disposed) return null;
      const current = await sample();
      if (
        !current ||
        generation !== turn ||
        anchor !== saved ||
        !continuous(saved, current)
      ) {
        if (generation === turn) anchor = null;
        return null;
      }
      // Native samples are floored milliseconds; round up conservatively.
      const elapsed = current.elapsedMs - saved.elapsedMs + 1;
      return Number.isSafeInteger(elapsed) && elapsed >= 1 ? elapsed : null;
    },
  };
}
