import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";

const inputSchema = z.strictObject({
  futureOnly: z.literal(true).optional(),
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

/** The caller holds the recipient lock. Legacy reminders may rely solely on
 * general preferences when the worker revalidates them. Pin only a removed
 * interval already confirmed for that recipient, never a new delivery. */
export async function preserveConfirmedOffsets(
  tx: Prisma.TransactionClient,
  recipientId: string,
  next: number[],
) {
  await tx.$executeRaw`
    INSERT INTO appointment_reminder_preferences
      (owner_id, appointment_id, recipient_id, offset_ms, confirmed_at)
    SELECT r.owner_id, r.appointment_id, r.recipient_id, g.offset_ms, r.confirmed_at
    FROM scheduled_reminders r
    JOIN timed_appointments a ON a.id=r.appointment_id AND a.owner_id=r.owner_id AND a.version=r.revision
    JOIN general_reminder_preferences g ON g.user_id=r.recipient_id
      AND g.offset_ms=EXTRACT(EPOCH FROM (a.starts_at-r.due_at))*1000
    WHERE r.recipient_id=${recipientId}::uuid AND r.confirmed_at IS NOT NULL
      AND r.processed_at IS NULL AND r.cancelled_at IS NULL
      AND a.deleted_at IS NULL AND a.completed_at IS NULL AND a.cancelled_at IS NULL
      AND (r.recipient_id=r.owner_id OR (a.visibility='SHARED'
        AND agenda_viewer_allowed(a.viewer_links,a.owner_id,r.recipient_id)
        AND EXISTS (SELECT 1 FROM appointment_assignments x
          JOIN owner_assistant_links l ON l.owner_id=x.owner_id AND l.assistant_id=x.assignee_id AND l.revision=x.link_revision AND l.status='ACTIVE'
          WHERE x.appointment_id=a.id AND x.owner_id=a.owner_id AND x.assignee_id=r.recipient_id
            AND x.removed_at IS NULL AND x.completed_at IS NULL)))
      AND NOT (g.offset_ms = ANY(${next.map((n) => BigInt(n))}::bigint[]))
    ON CONFLICT DO NOTHING`;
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
  return mutateCollaboration(prisma, async (tx, admit): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    await admit();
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
    if (pending && !parsed.data.futureOnly)
      return { status: "pending-reminders" };
    if (pending) await preserveConfirmedOffsets(tx, actor.userId, offsetsMs);
    await tx.$executeRaw`DELETE FROM general_reminder_preferences WHERE user_id = ${actor.userId}::uuid`;
    for (const offset of offsetsMs)
      await tx.$executeRaw`
      INSERT INTO general_reminder_preferences (user_id, offset_ms) VALUES (${actor.userId}::uuid, ${BigInt(offset)})
    `;
    return { status: "ok", offsetsMs };
  });
}
