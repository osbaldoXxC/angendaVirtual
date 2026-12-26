import { randomUUID } from "node:crypto";
import { z } from "zod";

// This process-local component accepts only already-authorized account scopes.
// It is deliberately not a persistence or authorization boundary.
const opaqueId = z.uuid().transform((value) => value.toLowerCase());
const signalSchema = z.strictObject({
  consentToken: opaqueId,
  deduplicationId: opaqueId,
  sessionId: opaqueId,
  context: z.strictObject({ hour: z.number().int().min(1).max(12) }),
  previous: z.enum(["am", "pm"]),
  corrected: z.enum(["am", "pm"]),
  correctionKind: z.enum(["interpretation", "change", "uncertain"]),
  correctedRevision: z.number().int().nonnegative().safe(),
  savedRevision: z.number().int().nonnegative().safe(),
  savedPeriod: z.enum(["am", "pm"]),
  outcome: z.enum(["saved", "cancelled", "failed", "ambiguous"]),
});
const querySchema = z.strictObject({
  hour: z.number().int().min(1).max(12),
  explicitPeriod: z.boolean(),
  clarificationPending: z.boolean(),
});
type Period = "am" | "pm";
type Context = { period: Period; sessions: Set<string> };
type Account = {
  enabled: boolean;
  token: string;
  pending: number;
  seen: Set<string>;
  contexts: Map<number, Context>;
};

/** Volatile, bounded per-account signals. Callers must authenticate and bind
 * account scope, and only report a save after its transaction has committed.
 * Never pass transcripts, names, addresses, audio or client identifiers. */
export function createAriPersonalization(options: { threshold?: number } = {}) {
  const threshold = options.threshold ?? 3;
  if (!Number.isSafeInteger(threshold) || threshold < 1 || threshold > 100)
    throw new RangeError("Invalid personalization threshold");
  const accounts = new Map<string, Account>();
  let generation = 0;
  let checkpoint = 0;
  let rebuildRequired = false;
  let running: AbortController | undefined;
  function invalidate() {
    generation++;
    running?.abort();
  }
  const accountId = (value: unknown) => opaqueId.safeParse(value);

  function setConsent(rawAccount: unknown, enabled: boolean) {
    const id = accountId(rawAccount);
    if (!id.success || typeof enabled !== "boolean") return false;
    const existing = accounts.get(id.data);
    if (existing) {
      if (existing.enabled !== enabled) {
        existing.token = randomUUID();
        if (!enabled && existing.contexts.size) rebuildRequired = true;
        invalidate();
      }
      existing.enabled = enabled;
    } else if (enabled) {
      if (accounts.size >= 1000) return false;
      accounts.set(id.data, {
        enabled,
        token: randomUUID(),
        pending: 0,
        seen: new Set(),
        contexts: new Map(),
      });
      invalidate();
    }
    return true;
  }

  function deleteLearning(rawAccount: unknown) {
    const id = accountId(rawAccount);
    if (!id.success) return false;
    // Deletion also revokes consent; re-enabling must be explicit.
    if (accounts.delete(id.data)) {
      rebuildRequired = true;
      invalidate();
    }
    return true;
  }

  function recordConfirmed(rawAccount: unknown, rawSignal: unknown) {
    const id = accountId(rawAccount);
    const parsed = signalSchema.safeParse(rawSignal);
    if (!id.success || !parsed.success) return false;
    const account = accounts.get(id.data);
    const signal = parsed.data;
    if (
      !account?.enabled ||
      account.token !== signal.consentToken ||
      signal.outcome !== "saved" ||
      signal.correctionKind !== "interpretation" ||
      signal.previous === signal.corrected ||
      signal.correctedRevision !== signal.savedRevision ||
      signal.corrected !== signal.savedPeriod ||
      account.seen.has(signal.deduplicationId) ||
      account.seen.size >= 10000
    )
      return false;
    account.seen.add(signal.deduplicationId);
    const prior = account.contexts.get(signal.context.hour);
    if (!prior || prior.period !== signal.corrected) {
      account.pending++;
      invalidate();
      account.contexts.set(signal.context.hour, {
        period: signal.corrected,
        sessions: new Set([signal.sessionId]),
      });
    } else if (
      prior.sessions.size < 100 &&
      !prior.sessions.has(signal.sessionId)
    ) {
      account.pending++;
      invalidate();
      prior.sessions.add(signal.sessionId);
    }
    return true;
  }

  function suggest(
    rawAccount: unknown,
    rawContext: unknown,
  ): Period | undefined {
    const id = accountId(rawAccount);
    const parsed = querySchema.safeParse(rawContext);
    if (
      !id.success ||
      !parsed.success ||
      parsed.data.explicitPeriod ||
      parsed.data.clarificationPending
    )
      return undefined;
    const account = accounts.get(id.data);
    if (!account?.enabled) return undefined;
    const context = account.contexts.get(parsed.data.hour);
    return context && context.sessions.size >= threshold
      ? context.period
      : undefined;
  }

  async function runBatch(
    run: (
      batch: ReadonlyArray<{ hour: number; period: Period; count: number }>,
      signal: AbortSignal,
      metadata: { generation: number; rebuildRequired: boolean },
    ) => Promise<void>,
    settings: { minimum: number; force?: boolean },
  ) {
    if (
      !Number.isSafeInteger(settings.minimum) ||
      settings.minimum < 1 ||
      settings.minimum > 1000000
    )
      throw new RangeError("Invalid batch minimum");
    if (running) return { status: "busy" as const };
    if (!settings.force && checkpoint === generation)
      return { status: "unchanged" as const };
    const counts = new Map<
      string,
      { hour: number; period: Period; count: number }
    >();
    let pending = 0;
    for (const account of accounts.values()) {
      if (!account.enabled) continue;
      pending += account.pending;
      for (const [hour, context] of account.contexts) {
        const key = `${hour}:${context.period}`;
        const item = counts.get(key) ?? {
          hour,
          period: context.period,
          count: 0,
        };
        item.count += context.sessions.size;
        counts.set(key, item);
      }
    }
    const batch = [...counts.values()].sort(
      (a, b) => a.hour - b.hour || a.period.localeCompare(b.period),
    );
    if (!rebuildRequired && !settings.force && pending < settings.minimum)
      return { status: "insufficient" as const };
    if (!batch.length && !rebuildRequired)
      return { status: "insufficient" as const };
    const version = generation;
    const controller = new AbortController();
    running = controller;
    try {
      await run(batch, controller.signal, {
        generation: version,
        rebuildRequired,
      });
      if (controller.signal.aborted || version !== generation)
        return { status: "invalidated" as const };
      checkpoint = version;
      rebuildRequired = false;
      for (const account of accounts.values())
        if (account.enabled) account.pending = 0;
      return { status: "completed" as const, generation: version };
    } catch {
      return {
        status: controller.signal.aborted
          ? ("invalidated" as const)
          : ("failed" as const),
      };
    } finally {
      if (running === controller) running = undefined;
    }
  }

  function startBatchScheduler(
    run: Parameters<typeof runBatch>[0],
    settings: { minimum: number; intervalMs: number },
  ) {
    if (
      !Number.isSafeInteger(settings.intervalMs) ||
      settings.intervalMs < 1000
    )
      throw new RangeError("Invalid batch interval");
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active: Promise<unknown> | undefined;
    const schedule = () => {
      timer = setTimeout(() => {
        active = runBatch(run, settings).finally(() => {
          if (!stopped) schedule();
        });
      }, settings.intervalMs);
      timer.unref?.();
    };
    schedule();
    return async () => {
      stopped = true;
      clearTimeout(timer);
      running?.abort();
      await active;
    };
  }

  return {
    startBatchScheduler,
    runBatch,
    setConsent,
    isEnabled: (rawAccount: unknown) => {
      const id = accountId(rawAccount);
      return id.success && accounts.get(id.data)?.enabled === true;
    },
    captureConsent: (rawAccount: unknown) => {
      const id = accountId(rawAccount);
      const account = id.success ? accounts.get(id.data) : undefined;
      return account?.enabled ? account.token : undefined;
    },
    pause: (id: unknown) => setConsent(id, false),
    deleteLearning,
    recordConfirmed,
    suggest,
  };
}

/** Classifies only unambiguous short corrections. Input is transient and is
 * never stored; callers still need a confirmed, matching saved revision. */
export function classifyAriCorrection(
  text: unknown,
): "interpretation" | "change" | "uncertain" {
  if (typeof text !== "string" || text.length > 120) return "uncertain";
  const normalized = text
    .normalize("NFC")
    .trim()
    .toLocaleLowerCase("es-MX")
    .replace(/[.!]+$/u, "")
    .trim();
  if (/^dije (?:por la|de la) (?:mañana|tarde|noche)$/u.test(normalized))
    return "interpretation";
  if (/^mejor cámbiala (?:a|para) la (?:mañana|tarde|noche)$/u.test(normalized))
    return "change";
  return "uncertain";
}
