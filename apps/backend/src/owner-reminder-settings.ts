import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";
import { preserveConfirmedOffsets } from "./general-reminder-preferences.js";

const id = z.uuid().transform((v) => v.toLowerCase());
const offsets = z
  .array(z.number().int().min(60000).max(31536000000))
  .max(20)
  .refine((v) => new Set(v).size === v.length)
  .transform((v) => [...v].sort((a, b) => a - b));
const inputSchema = z.strictObject({
  appointmentId: id,
  revision: z.number().int().positive().max(2147483647),
  offsetsMs: offsets,
  saveAsDefault: z.boolean(),
  confirmed: z.literal(true),
  observedOffsetsMs: offsets.nullable(),
  observedDefaultsMs: offsets,
});
type Status =
  | "ok"
  | "invalid"
  | "unauthorized"
  | "not-found"
  | "version-conflict"
  | "state-conflict"
  | "unavailable";
type Snapshot =
  | {
      status: "ok";
      revision: number;
      defaultsMs: number[];
      offsetsMs: number[] | null;
      startsAt: Date;
    }
  | { status: Exclude<Status, "ok"> };

async function snapshot(
  tx: Prisma.TransactionClient,
  owner: string,
  appointmentId: string,
): Promise<Snapshot> {
  const [appointment] = await tx.$queryRaw<
    Array<{
      version: number;
      starts_at: Date;
      owner_reminders_revision: number | null;
    }>
  >`
    SELECT version, starts_at, owner_reminders_revision FROM timed_appointments
    WHERE id = ${appointmentId}::uuid AND owner_id = ${owner}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL AND completed_at IS NULL FOR UPDATE`;
  if (!appointment) return { status: "not-found" };
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${owner}::uuid FOR UPDATE`;
  const defaults = await tx.$queryRaw<
    Array<{ offset_ms: bigint }>
  >`SELECT offset_ms FROM general_reminder_preferences WHERE user_id = ${owner}::uuid ORDER BY offset_ms`;
  // Include legacy and advanced schedules. A cancelled interval must not
  // silently return when the owner opens the quick editor again.
  const scheduled = await tx.$queryRaw<
    Array<{
      due_at: Date;
      cancelled_at: Date | null;
      processed_at: Date | null;
    }>
  >`SELECT due_at, cancelled_at, processed_at FROM scheduled_reminders
    WHERE owner_id = ${owner}::uuid AND appointment_id = ${appointmentId}::uuid
      AND recipient_id = ${owner}::uuid AND revision = ${appointment.version}
    ORDER BY due_at DESC FOR UPDATE`;
  return {
    status: "ok",
    revision: appointment.version,
    startsAt: appointment.starts_at,
    defaultsMs: defaults.map((r) => Number(r.offset_ms)),
    offsetsMs:
      appointment.owner_reminders_revision === appointment.version ||
      scheduled.length > 0
        ? scheduled
            .filter((r) => !r.cancelled_at && !r.processed_at)
            .map((r) => appointment.starts_at.getTime() - r.due_at.getTime())
        : null,
  };
}

export async function getOwnerReminderSettings(
  prisma: PrismaClient,
  token: unknown,
  rawId: unknown,
  clock: () => Date,
) {
  const parsed = id.safeParse(rawId);
  if (!parsed.success) return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    const result = await snapshot(tx, actor.userId, parsed.data);
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    return result;
  });
}

export async function saveOwnerReminderSettings(
  prisma: PrismaClient,
  token: unknown,
  body: unknown,
  clock: () => Date,
): Promise<{
  status: Status;
  revision?: number;
  defaultsMs?: number[];
  offsetsMs?: number[] | null;
}> {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const input = parsed.data;
  return mutateCollaboration(
    prisma,
    async (
      tx,
      admit,
    ): Promise<{
      status: Status;
      revision?: number;
      defaultsMs?: number[];
      offsetsMs?: number[] | null;
    }> => {
      const actor = await authenticateAccessToken(tx, token, clock);
      if (!actor) return { status: "unauthorized" };
      const [calendar] = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
      if (!calendar) return { status: "not-found" };
      const actual = await snapshot(tx, actor.userId, input.appointmentId);
      if (actual.status !== "ok") return actual;
      if (actual.revision !== input.revision)
        return { status: "version-conflict" };
      if (
        JSON.stringify(actual.offsetsMs) !==
          JSON.stringify(input.observedOffsetsMs) ||
        JSON.stringify(actual.defaultsMs) !==
          JSON.stringify(input.observedDefaultsMs)
      )
        return { status: "state-conflict" };
      await admit();
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          due_at: Date;
          cancelled_at: Date | null;
          processed_at: Date | null;
          outbox_id: string | null;
          outbox_cancelled: Date | null;
          dispatched_at: Date | null;
          delivery_attempted_at: Date | null;
        }>
      >`
      SELECT r.id, r.due_at, r.cancelled_at, r.processed_at, o.id AS outbox_id, o.cancelled_at AS outbox_cancelled, o.dispatched_at, o.delivery_attempted_at
      FROM scheduled_reminders r LEFT JOIN reminder_outbox o ON o.reminder_id = r.id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${input.appointmentId}::uuid AND r.recipient_id = ${actor.userId}::uuid AND r.revision = ${input.revision} FOR UPDATE OF r`;
      for (const row of rows)
        if (row.outbox_id)
          await tx.$queryRaw`SELECT id FROM reminder_outbox WHERE id = ${row.outbox_id}::uuid FOR UPDATE`;
      // Re-read after locking the outbox: a dispatcher could have acted while waiting.
      const outboxes = await tx.$queryRaw<
        Array<{
          reminder_id: string;
          cancelled_at: Date | null;
          dispatched_at: Date | null;
          delivery_attempted_at: Date | null;
        }>
      >`SELECT o.reminder_id, o.cancelled_at, o.dispatched_at, o.delivery_attempted_at FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${input.appointmentId}::uuid AND r.recipient_id = ${actor.userId}::uuid AND r.revision = ${input.revision}`;
      const byId = new Map(outboxes.map((o) => [o.reminder_id, o]));
      const due = input.offsetsMs.map(
        (offset) => new Date(actual.startsAt.getTime() - offset),
      );
      const now = clock();
      const current = await authenticateAccessToken(tx, token, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" };
      if (actual.startsAt <= now || due.some((d) => d <= now))
        return { status: "invalid" };
      const wanted = new Set(due.map((d) => d.getTime()));
      for (const row of rows) {
        const outbox = byId.get(row.id);
        const immutable =
          row.processed_at ||
          !outbox ||
          outbox.dispatched_at ||
          outbox.delivery_attempted_at;
        if (
          immutable &&
          (wanted.has(row.due_at.getTime()) ||
            (!row.processed_at && !row.cancelled_at))
        )
          return { status: "state-conflict" };
      }
      for (const row of rows) {
        const outbox = byId.get(row.id);
        if (
          !outbox ||
          row.processed_at ||
          outbox.dispatched_at ||
          outbox.delivery_attempted_at
        )
          continue;
        const keep = wanted.has(row.due_at.getTime());
        await tx.$executeRaw`UPDATE scheduled_reminders SET cancelled_at = ${keep ? null : now} WHERE id = ${row.id}::uuid`;
        await tx.$executeRaw`UPDATE reminder_outbox SET cancelled_at = ${keep ? null : now}, reservation_digest = NULL, reservation_session_id = NULL, reserved_at = NULL, reserved_until = NULL WHERE id = ${row.outbox_id}::uuid`;
      }
      const existing = new Set(rows.map((r) => r.due_at.getTime()));
      for (const instant of due)
        if (!existing.has(instant.getTime())) {
          const reminder = randomUUID();
          await tx.$executeRaw`INSERT INTO scheduled_reminders (id, owner_id, appointment_id, revision, recipient_id, due_at, created_at, confirmed_at) VALUES (${reminder}::uuid, ${actor.userId}::uuid, ${input.appointmentId}::uuid, ${input.revision}, ${actor.userId}::uuid, ${instant}, ${now}, ${now})`;
          await tx.$executeRaw`INSERT INTO reminder_outbox (id, reminder_id, created_at) VALUES (${randomUUID()}::uuid, ${reminder}::uuid, ${now})`;
        }
      await tx.$executeRaw`DELETE FROM appointment_reminder_preferences WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${input.appointmentId}::uuid AND recipient_id = ${actor.userId}::uuid`;
      for (const offset of input.offsetsMs)
        await tx.$executeRaw`INSERT INTO appointment_reminder_preferences (owner_id, appointment_id, recipient_id, offset_ms, confirmed_at) VALUES (${actor.userId}::uuid, ${input.appointmentId}::uuid, ${actor.userId}::uuid, ${BigInt(offset)}, ${now})`;
      await tx.$executeRaw`UPDATE timed_appointments SET owner_reminders_revision = ${input.revision} WHERE id = ${input.appointmentId}::uuid AND owner_id = ${actor.userId}::uuid`;
      if (input.saveAsDefault) {
        await preserveConfirmedOffsets(tx, actor.userId, input.offsetsMs);
        await tx.$executeRaw`DELETE FROM general_reminder_preferences WHERE user_id = ${actor.userId}::uuid`;
        for (const offset of input.offsetsMs)
          await tx.$executeRaw`INSERT INTO general_reminder_preferences (user_id, offset_ms) VALUES (${actor.userId}::uuid, ${BigInt(offset)})`;
      }
      const finalActor = await authenticateAccessToken(tx, token, clock);
      const finalTime = clock();
      if (!finalActor || finalActor.sessionId !== actor.sessionId)
        return { status: "unauthorized" };
      if (actual.startsAt <= finalTime || due.some((d) => d <= finalTime))
        return { status: "invalid" };
      return {
        status: "ok",
        revision: input.revision,
        offsetsMs: input.offsetsMs,
        defaultsMs: input.saveAsDefault ? input.offsetsMs : actual.defaultsMs,
      };
    },
  );
}
