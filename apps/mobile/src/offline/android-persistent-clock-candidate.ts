import { requireOptionalNativeModule } from "expo";
import * as SecureStore from "expo-secure-store";
import { AppState, Platform } from "react-native";

type Scope = {
  origin: string;
  actorId: string;
  ownerId: string;
  sessionId: string;
};
type Sample = {
  source: "android.elapsedRealtime.bootCount";
  processToken: string;
  bootCount: number;
  elapsedMs: number;
};
type Anchor = {
  format: 1;
  scope: Scope;
  source: Sample["source"];
  bootCount: number;
  elapsedMs: number;
};
type NativeClock = { sample(): Promise<unknown> };
type OwnAgendaSessionState = { status: string; id?: unknown };
export type OwnAgendaRevalidationTransport = {
  loadCurrentSession(): Promise<OwnAgendaSessionState>;
  read(path: string): Promise<Response | null>;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const handlePattern = /^[a-f0-9]{32}$/;
const options: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
function normalized(value: Scope): Scope | null {
  try {
    const u = new URL(value.origin);
    if (
      u.protocol !== "https:" ||
      u.origin !== value.origin ||
      u.username ||
      u.password ||
      ![value.actorId, value.ownerId, value.sessionId].every((x) =>
        uuid.test(x),
      )
    )
      return null;
    return {
      origin: u.origin,
      actorId: value.actorId.toLowerCase(),
      ownerId: value.ownerId.toLowerCase(),
      sessionId: value.sessionId.toLowerCase(),
    };
  } catch {
    return null;
  }
}
function sameScope(a: Scope, b: Scope) {
  return (
    a.origin === b.origin &&
    a.actorId === b.actorId &&
    a.ownerId === b.ownerId &&
    a.sessionId === b.sessionId
  );
}

/**
 * Revalidates only the signed-in user's own agenda through existing auth APIs.
 * `apiOrigin` must be the same origin supplied to createMobileSession; no
 * delegated owner or caller-provided owner is accepted by this adapter.
 */
export function createOwnAgendaScopeRevalidator(
  scopeInput: Scope,
  apiOrigin: string,
  transport: OwnAgendaRevalidationTransport,
): () => Promise<Scope | null> {
  const scope = normalized(scopeInput);
  let exactOrigin = false;
  try {
    const url = new URL(apiOrigin);
    exactOrigin =
      !!scope &&
      url.protocol === "https:" &&
      url.origin === apiOrigin &&
      !url.username &&
      !url.password &&
      scope.origin === apiOrigin;
  } catch {
    exactOrigin = false;
  }
  const currentSessionMatches = async () => {
    const current = await transport.loadCurrentSession();
    return (
      current?.status === "active" &&
      typeof current.id === "string" &&
      uuid.test(current.id) &&
      current.id.toLowerCase() === scope?.sessionId
    );
  };
  return async () => {
    if (!exactOrigin || !scope || scope.actorId !== scope.ownerId) return null;
    try {
      if (!(await currentSessionMatches())) return null;
      const response = await transport.read("/api/v1/appointments/mine");
      if (!response || response.status !== 200) return null;
      const value: unknown = await response.json();
      if (!value || typeof value !== "object" || Array.isArray(value))
        return null;
      const data = value as { calendarId?: unknown; ownerId?: unknown };
      if (
        Object.keys(data).sort().join(",") !== "calendarId,ownerId" ||
        typeof data.calendarId !== "string" ||
        !uuid.test(data.calendarId) ||
        typeof data.ownerId !== "string" ||
        !uuid.test(data.ownerId) ||
        data.ownerId.toLowerCase() !== scope.actorId ||
        data.ownerId.toLowerCase() !== scope.ownerId
      )
        return null;
      if (!(await currentSessionMatches())) return null;
      return scope;
    } catch {
      return null;
    }
  };
}
function sampleValue(value: unknown): value is Sample {
  if (!value || typeof value !== "object") return false;
  const s = value as Sample;
  return (
    s.source === "android.elapsedRealtime.bootCount" &&
    typeof s.processToken === "string" &&
    uuid.test(s.processToken) &&
    Number.isSafeInteger(s.bootCount) &&
    s.bootCount >= 0 &&
    Number.isSafeInteger(s.elapsedMs) &&
    s.elapsedMs >= 0
  );
}
function anchorValue(value: unknown, scope: Scope): value is Anchor {
  if (!value || typeof value !== "object") return false;
  const a = value as Anchor;
  if (
    Object.keys(a).sort().join(",") !==
      "bootCount,elapsedMs,format,scope,source" ||
    a.format !== 1 ||
    a.source !== "android.elapsedRealtime.bootCount" ||
    !Number.isSafeInteger(a.bootCount) ||
    a.bootCount < 0 ||
    !Number.isSafeInteger(a.elapsedMs) ||
    a.elapsedMs < 0 ||
    !a.scope ||
    Object.keys(a.scope).sort().join(",") !== "actorId,origin,ownerId,sessionId"
  )
    return false;
  const parsed = normalized(a.scope);
  return !!parsed && sameScope(parsed, scope);
}

/**
 * Candidate only. A trusted integration must provide durable purge/cleanup
 * status, serialize scope lifecycle across processes, exclude SecureStore from
 * backup and authenticate the exact scope online. This is not device
 * attestation or protection against rollback on a compromised device.
 * iOS intentionally cannot restore anchors without a documented boot identity.
 */
export function createAndroidPersistentClockCandidate(input: {
  handle: string;
  scope: Scope;
  mayAccessScope(): Promise<boolean>;
}) {
  const scope = normalized(input.scope);
  const key = handlePattern.test(input.handle)
    ? `agenda.offline.clock.${input.handle}`
    : null;
  let native: NativeClock | null = null;
  try {
    if (Platform.OS === "android" && scope && key)
      native = requireOptionalNativeModule<NativeClock>(
        "AgendaMonotonicCandidate",
      );
  } catch {
    native = null;
  }
  let anchor: Anchor | null = null;
  let processToken: string | null = null;
  let generation = 0;
  let working = false;
  let disposed = false;
  const subscription = AppState.addEventListener("change", (state) => {
    if (state !== "active") {
      generation++;
      anchor = null;
      processToken = null;
    }
  });
  async function sample(): Promise<Sample | null> {
    try {
      if (!native || AppState.currentState !== "active") return null;
      const result = await native.sample();
      return AppState.currentState === "active" && sampleValue(result)
        ? result
        : null;
    } catch {
      return null;
    }
  }
  async function permitted(): Promise<boolean> {
    try {
      return (
        !disposed &&
        !!scope &&
        !!key &&
        Platform.OS === "android" &&
        AppState.currentState === "active" &&
        (await input.mayAccessScope()) === true
      );
    } catch {
      return false;
    }
  }
  function matches(a: Anchor, s: Sample) {
    return (
      a.source === s.source &&
      a.bootCount === s.bootCount &&
      s.elapsedMs >= a.elapsedMs
    );
  }
  return {
    /** Synchronously forget RAM on lock/scope change. Durable revocation must first mark purge. */
    invalidate() {
      generation++;
      anchor = null;
      processToken = null;
    },
    dispose() {
      disposed = true;
      generation++;
      anchor = null;
      processToken = null;
      subscription.remove();
    },
    /** Only after a trusted authenticated server check of this exact scope. */
    async validateOnline(
      revalidateExactScope: () => Promise<Scope | null>,
    ): Promise<boolean> {
      if (
        !scope ||
        !key ||
        working ||
        disposed ||
        typeof revalidateExactScope !== "function"
      )
        return false;
      working = true;
      anchor = null;
      processToken = null;
      const turn = ++generation;
      try {
        if (!(await permitted()) || generation !== turn) return false;
        const before = await sample();
        if (!before || generation !== turn) return false;
        const evidence = await revalidateExactScope();
        const checked = evidence && normalized(evidence);
        if (!checked || !sameScope(scope, checked) || generation !== turn)
          return false;
        const after = await sample();
        if (
          !after ||
          before.processToken !== after.processToken ||
          before.bootCount !== after.bootCount ||
          after.elapsedMs < before.elapsedMs ||
          !(await permitted()) ||
          generation !== turn
        )
          return false;
        const saved: Anchor = {
          format: 1,
          scope,
          source: before.source,
          bootCount: before.bootCount,
          elapsedMs: before.elapsedMs,
        };
        await SecureStore.setItemAsync(key, JSON.stringify(saved), options);
        if (!(await permitted()) || generation !== turn) return false;
        const readBack = await SecureStore.getItemAsync(key, options);
        if (
          readBack !== JSON.stringify(saved) ||
          generation !== turn ||
          !(await permitted())
        )
          return false;
        anchor = saved;
        processToken = after.processToken;
        return true;
      } catch {
        return false;
      } finally {
        working = false;
      }
    },
    /** Restore the same anchor after process restart; this never refreshes it. */
    async restore(): Promise<boolean> {
      if (!scope || !key || working || disposed) return false;
      working = true;
      anchor = null;
      processToken = null;
      const turn = ++generation;
      try {
        if (!(await permitted()) || generation !== turn) return false;
        const raw = await SecureStore.getItemAsync(key, options);
        if (!raw || generation !== turn) return false;
        const parsed: unknown = JSON.parse(raw);
        if (!anchorValue(parsed, scope)) return false;
        const now = await sample();
        if (
          !now ||
          !matches(parsed, now) ||
          !(await permitted()) ||
          generation !== turn
        )
          return false;
        anchor = parsed;
        processToken = now.processToken;
        return true;
      } catch {
        return false;
      } finally {
        working = false;
      }
    },
    async trustedElapsedMs(): Promise<number | null> {
      const saved = anchor;
      const token = processToken;
      const turn = generation;
      if (!saved || !token || !(await permitted()) || generation !== turn)
        return null;
      const now = await sample();
      if (
        !now ||
        now.processToken !== token ||
        !matches(saved, now) ||
        generation !== turn ||
        !(await permitted())
      ) {
        if (generation === turn) {
          anchor = null;
          processToken = null;
        }
        return null;
      }
      const elapsed = now.elapsedMs - saved.elapsedMs + 1;
      return Number.isSafeInteger(elapsed) && elapsed >= 1 ? elapsed : null;
    },
    /** Invoke only within durable marked purge; a failed deletion remains pending. */
    async deleteForPurge(): Promise<boolean> {
      generation++;
      anchor = null;
      processToken = null;
      if (!key || Platform.OS !== "android") return false;
      try {
        await SecureStore.deleteItemAsync(key, options);
        return (await SecureStore.getItemAsync(key, options)) === null;
      } catch {
        return false;
      }
    },
  };
}
