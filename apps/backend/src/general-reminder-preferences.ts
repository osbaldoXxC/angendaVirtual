import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

const inputSchema = z.strictObject({
  offsetsMs: z.array(z.number().int().min(60000).max(31536000000)).max(1000),
});
type Result =
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "unavailable"
        | "pending-reminders"
        | "too-many";
    }
  | { status: "ok"; offsetsMs: number[] };

/** Preferences belong to the authenticated recipient, including when another owner schedules a reminder. */
export async function getGeneralReminderPreferences(
  prisma: PrismaClient,
  token: unknown,
  clock: () => Date,
): Promise<Result> {
  return prisma.$transaction(async (tx): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${actor.userId}::uuid FOR UPDATE`;
    const rows = await tx.$queryRaw<Array<{ offset_ms: bigint }>>`
      SELECT offset_ms FROM general_reminder_preferences WHERE user_id = ${actor.userId}::uuid ORDER BY offset_ms
    `;
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    return {
      status: "ok",
      offsetsMs: rows.map((row) => Number(row.offset_ms)),
    };
  });
}

/** Replacement is serialized with scheduling and never rewrites already confirmed reminders. */
export async function replaceGeneralReminderPreferences(
  prisma: PrismaClient,
  token: unknown,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const offsetsMs = [...new Set(parsed.data.offsetsMs)].sort((a, b) => a - b);
  if (offsetsMs.length > 20) return { status: "too-many" };
  return prisma.$transaction(async (tx): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    // The scheduling path takes the same user lock before reading preferences,
    // including when the preference set is empty.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${actor.userId}::uuid FOR UPDATE`;
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const existing = await tx.$queryRaw<Array<{ offset_ms: bigint }>>`
      SELECT offset_ms FROM general_reminder_preferences WHERE user_id = ${actor.userId}::uuid ORDER BY offset_ms
    `;
    if (
      existing.length === offsetsMs.length &&
      existing.every((row, i) => Number(row.offset_ms) === offsetsMs[i])
    ) {
      return { status: "ok", offsetsMs };
    }
    const [pending] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT r.id FROM scheduled_reminders r WHERE r.recipient_id = ${actor.userId}::uuid AND (
        (r.cancelled_at IS NULL AND r.processed_at IS NULL) OR EXISTS (
          SELECT 1 FROM reminder_outbox o WHERE o.reminder_id = r.id
            AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL
        )
      ) LIMIT 1
    `;
    if (pending) return { status: "pending-reminders" };
    await tx.$executeRaw`DELETE FROM general_reminder_preferences WHERE user_id = ${actor.userId}::uuid`;
    for (const offset of offsetsMs)
      await tx.$executeRaw`
      INSERT INTO general_reminder_preferences (user_id, offset_ms) VALUES (${actor.userId}::uuid, ${BigInt(offset)})
    `;
    return { status: "ok", offsetsMs };
  });
}
