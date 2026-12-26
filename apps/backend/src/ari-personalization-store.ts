import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { runAgendaMutation } from "./calendar-repository.js";
import { authenticateAccessToken } from "./session-tokens.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const confirmedSignal = z.strictObject({
  consentToken: id,
  deduplicationId: id,
  sessionId: id,
  context: z.strictObject({ hour: z.number().int().min(1).max(12) }),
  previous: z.enum(["am", "pm"]),
  corrected: z.enum(["am", "pm"]),
  correctionKind: z.literal("interpretation"),
  correctedRevision: z.number().int().nonnegative().safe(),
  savedRevision: z.number().int().nonnegative().safe(),
  savedPeriod: z.enum(["am", "pm"]),
  outcome: z.literal("saved"),
});
export type AriConfirmedSignal = z.infer<typeof confirmedSignal>;
export type AriSavedVerifier = (
  tx: Prisma.TransactionClient,
  actor: { userId: string; sessionId: string },
  signal: AriConfirmedSignal,
) => Promise<boolean>;
type Preference = {
  enabled: boolean;
  generation: string;
  rebuild_required: boolean;
};

/** Backend-only service. A verifier must establish the confirmed revision from
 * authoritative data inside the supplied transaction, never from request data. */
export function createAriPersonalizationStore(
  db: PrismaClient,
  clock: () => Date,
) {
  async function get(accessToken: string) {
    return db.$transaction(async (tx) => {
      const actor = await authenticateAccessToken(tx, accessToken, clock);
      if (!actor) return { status: "unauthorized" as const };
      const [row] = await tx.$queryRaw<Preference[]>`
        SELECT enabled, generation::text, rebuild_required FROM ari_learning_preferences
        WHERE account_id = ${actor.userId}::uuid
      `;
      const current = await authenticateAccessToken(tx, accessToken, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      return {
        status: "ok" as const,
        enabled: row?.enabled ?? false,
        generation: row?.generation ?? null,
        rebuildRequired: row?.rebuild_required ?? false,
      };
    });
  }

  async function change(
    accessToken: string,
    operation: "enable" | "pause" | "erase",
  ) {
    return runAgendaMutation(db, async (tx, admit) => {
      const actor = await authenticateAccessToken(tx, accessToken, clock);
      if (!actor) return { status: "unauthorized" as const };
      const current = await authenticateAccessToken(tx, accessToken, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      await admit();
      // Upsert establishes a lock even when two first requests race.
      const proposed = randomUUID();
      await tx.$executeRaw`
        INSERT INTO ari_learning_preferences (account_id, enabled, generation)
        VALUES (${actor.userId}::uuid, false, ${proposed}::uuid)
        ON CONFLICT (account_id) DO NOTHING
      `;
      const [row] = await tx.$queryRaw<Preference[]>`
        SELECT enabled, generation::text, rebuild_required FROM ari_learning_preferences
        WHERE account_id = ${actor.userId}::uuid FOR UPDATE
      `;
      if (!row) return { status: "unavailable" as const };
      const checked = await authenticateAccessToken(tx, accessToken, clock);
      if (!checked || checked.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      const enabled = operation === "enable";
      const rotate = operation === "erase" || row.enabled !== enabled;
      const generation = rotate ? randomUUID() : row.generation;
      const rebuildRequired =
        row.rebuild_required ||
        operation === "erase" ||
        (operation === "pause" && row.enabled);
      if (operation === "erase")
        await tx.$executeRaw`DELETE FROM ari_learning_signals WHERE account_id = ${actor.userId}::uuid`;
      await tx.$executeRaw`
        UPDATE ari_learning_preferences SET enabled = ${enabled}, generation = ${generation}::uuid,
          rebuild_required = ${rebuildRequired} WHERE account_id = ${actor.userId}::uuid
      `;
      return { status: "ok" as const, enabled, generation, rebuildRequired };
    });
  }

  async function suggest(
    accessToken: string,
    rawContext: unknown,
    threshold = 3,
  ) {
    const parsed = z
      .strictObject({
        hour: z.number().int().min(1).max(12),
        explicitPeriod: z.boolean(),
        clarificationPending: z.boolean(),
      })
      .safeParse(rawContext);
    if (
      !parsed.success ||
      !Number.isSafeInteger(threshold) ||
      threshold < 1 ||
      threshold > 100
    )
      return { status: "invalid" as const };
    return db.$transaction(async (tx) => {
      const actor = await authenticateAccessToken(tx, accessToken, clock);
      if (!actor) return { status: "unauthorized" as const };
      const [preference] = await tx.$queryRaw<Preference[]>`
        SELECT enabled, generation::text, rebuild_required FROM ari_learning_preferences
        WHERE account_id = ${actor.userId}::uuid FOR SHARE
      `;
      if (
        !preference?.enabled ||
        parsed.data.explicitPeriod ||
        parsed.data.clarificationPending
      )
        return { status: "ok" as const, period: null };
      const [result] = await tx.$queryRaw<
        Array<{ period: "am" | "pm"; count: number }>
      >`
        WITH latest AS (
          SELECT period FROM ari_learning_signals
          WHERE account_id = ${actor.userId}::uuid AND hour = ${parsed.data.hour}
          ORDER BY id DESC LIMIT 1
        ), boundary AS (
          SELECT COALESCE(MAX(id), 0) AS id FROM ari_learning_signals
          WHERE account_id = ${actor.userId}::uuid AND hour = ${parsed.data.hour}
            AND period <> (SELECT period FROM latest)
        )
        SELECT latest.period, COUNT(DISTINCT signal.session_id)::int AS count
        FROM latest CROSS JOIN ari_learning_signals signal CROSS JOIN boundary
        WHERE signal.account_id = ${actor.userId}::uuid AND signal.hour = ${parsed.data.hour}
          AND signal.id > boundary.id AND signal.period = latest.period
        GROUP BY latest.period
      `;
      const current = await authenticateAccessToken(tx, accessToken, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      return {
        status: "ok" as const,
        period: result && result.count >= threshold ? result.period : null,
      };
    });
  }
  async function recordConfirmed(
    accessToken: string,
    input: unknown,
    verifySaved: AriSavedVerifier,
  ) {
    const parsed = confirmedSignal.safeParse(input);
    if (!parsed.success || typeof verifySaved !== "function")
      return { status: "invalid" as const };
    const signal = parsed.data;
    if (
      signal.previous === signal.corrected ||
      signal.savedPeriod !== signal.corrected ||
      signal.correctedRevision !== signal.savedRevision
    )
      return { status: "invalid" as const };
    return runAgendaMutation(db, async (tx, admit) => {
      const actor = await authenticateAccessToken(tx, accessToken, clock);
      if (!actor) return { status: "unauthorized" as const };
      await admit();
      const [row] = await tx.$queryRaw<Preference[]>`
        SELECT enabled, generation::text, rebuild_required FROM ari_learning_preferences
        WHERE account_id = ${actor.userId}::uuid FOR UPDATE
      `;
      if (!row?.enabled || row.generation !== signal.consentToken)
        return { status: "disabled" as const };
      if (
        !(await verifySaved(
          tx,
          { userId: actor.userId, sessionId: actor.sessionId },
          signal,
        ))
      )
        return { status: "unverified" as const };
      const current = await authenticateAccessToken(tx, accessToken, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      const [count] = await tx.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS count FROM ari_learning_signals WHERE account_id = ${actor.userId}::uuid
      `;
      if (!count || count.count >= 10000) return { status: "full" as const };
      const [last] = await tx.$queryRaw<Array<{ period: "am" | "pm" }>>`
        SELECT period FROM ari_learning_signals WHERE account_id = ${actor.userId}::uuid
          AND hour = ${signal.context.hour} ORDER BY id DESC LIMIT 1
      `;
      const inserted = await tx.$executeRaw`
        INSERT INTO ari_learning_signals (account_id, deduplication_id, session_id, hour, period)
        VALUES (${actor.userId}::uuid, ${signal.deduplicationId}::uuid, ${signal.sessionId}::uuid,
          ${signal.context.hour}, ${signal.corrected}) ON CONFLICT DO NOTHING
      `;
      if (inserted === 1 && last && last.period !== signal.corrected) {
        await tx.$executeRaw`UPDATE ari_learning_preferences SET rebuild_required = TRUE WHERE account_id = ${actor.userId}::uuid`;
      }
      return {
        status: inserted === 1 ? ("recorded" as const) : ("duplicate" as const),
      };
    });
  }

  return {
    get,
    suggest,
    enable: (token: string) => change(token, "enable"),
    pause: (token: string) => change(token, "pause"),
    erase: (token: string) => change(token, "erase"),
    recordConfirmed,
  };
}
