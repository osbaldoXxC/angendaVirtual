import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { civilTimeZone } from "./civil-temporal.js";
import { mutateCollaboration } from "./collaboration-mutation.js";
import { reconcileCivilReminders } from "./reminder-service.js";
import { authenticateAccessToken } from "./session-tokens.js";

const uuid = z.uuid().transform((v) => v.toLowerCase());
const base = z.strictObject({
  appointmentId: uuid,
  revision: z.number().int().positive().max(2147483647),
});
const create = base.extend({
  confirmed: z.literal(true),
  timeZone: civilTimeZone,
  anchors: z.array(z.string().max(40)).min(1),
});
const cancel = base.extend({ reminderId: uuid });

type Result = {
  status:
    | "created"
    | "cancelled"
    | "invalid"
    | "unauthorized"
    | "not-found"
    | "version-conflict"
    | "unavailable"
    | "too-many"
    | "state-conflict"
    | "expired"
    | "replayed";
};

async function lockAppointment(
  tx: Prisma.TransactionClient,
  ownerId: string,
  appointmentId: string,
) {
  await tx.$queryRaw`SELECT id FROM calendars WHERE owner_id=${ownerId}::uuid FOR UPDATE`;
  const [appointment] = await tx.$queryRaw<
    Array<{
      version: number;
      startDate: string;
      zone: string | null;
      recurring: boolean;
      cancelledAt: Date | null;
      completedAt: Date | null;
      deletedAt: Date | null;
    }>
  >`
    SELECT a.version, to_char(a.start_date,'YYYY-MM-DD') AS "startDate",
      a.cancelled_at AS "cancelledAt", a.deleted_at AS "deletedAt", a.completed_at AS "completedAt",
      o.series_id IS NOT NULL AS recurring, r.rule->>'timeZone' AS zone
    FROM civil_appointments a
    LEFT JOIN civil_recurrence_occurrences o ON o.appointment_id=a.id AND o.owner_id=a.owner_id
    LEFT JOIN civil_recurrence_revisions r ON r.series_id=o.series_id AND r.owner_id=o.owner_id AND r.revision=o.source_revision
    WHERE a.owner_id=${ownerId}::uuid AND a.id=${appointmentId}::uuid FOR UPDATE OF a`;
  return appointment;
}

// A standalone civil date has no stored zone. The owner explicitly supplies it
// with the first reminder. Series occurrences use the original rule's zone.
export async function changeCivilReminders(
  db: PrismaClient,
  token: unknown,
  action: "create" | "cancel",
  raw: unknown,
  clock: () => Date,
) {
  const parsed = (action === "create" ? create : cancel).safeParse(raw);
  if (!parsed.success) return { status: "invalid" as const };
  const input = parsed.data;
  return mutateCollaboration<Result>(db, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    const ownerId = actor.userId;
    const appointment = await lockAppointment(tx, ownerId, input.appointmentId);
    if (!appointment || appointment.deletedAt) return { status: "not-found" };
    if (appointment.version !== input.revision)
      return { status: "version-conflict" };
    if (appointment.completedAt || appointment.cancelledAt)
      return { status: "state-conflict" };
    const scope = {
      ownerId,
      appointmentId: input.appointmentId,
      revision: input.revision,
    };
    // Serialize with the expiry worker before deciding whether to cancel or replay.
    const existing = await tx.$queryRaw<
      Array<{
        id: string;
        timeZone: string;
        dueAt: Date;
        confirmedAt: Date;
        expiredAt: Date | null;
        cancelledAt: Date | null;
      }>
    >`SELECT id, time_zone AS "timeZone", due_at AS "dueAt",
      confirmed_at AS "confirmedAt", expired_at AS "expiredAt", cancelled_at AS "cancelledAt"
      FROM civil_reminders WHERE owner_id=${ownerId}::uuid AND appointment_id=${input.appointmentId}::uuid
        AND revision=${input.revision} ORDER BY due_at,id FOR UPDATE`;
    await admit();
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const now = clock();
    if ("reminderId" in input) {
      const row = existing.find((row) => row.id === input.reminderId);
      if (!row) return { status: "not-found" };
      if (row.cancelledAt) return { status: "cancelled" };
      if (row.expiredAt || row.dueAt <= now) return { status: "expired" };
      if (
        row.confirmedAt > now ||
        (await tx.reminderDeliveryAttempt.count({
          where: { civilReminderId: row.id },
        }))
      )
        return { status: "state-conflict" };
      const cancelledAt = clock();
      if (row.dueAt <= cancelledAt) return { status: "expired" };
      await tx.civilReminder.update({
        where: { id: row.id },
        data: { cancelledAt },
      });
      return { status: "cancelled" };
    }
    const { timeZone } = input;
    if (
      (appointment.recurring && appointment.zone !== timeZone) ||
      existing.some((row) => row.timeZone !== timeZone || row.confirmedAt > now)
    )
      return { status: "state-conflict" };
    const choices = reconcileCivilReminders(
      input.anchors.map((anchor) => ({ recipientId: ownerId, anchor })),
      input.revision,
      { ...appointment, timeZone },
      new Set([ownerId]),
      now,
    );
    const pending = [];
    for (const choice of choices) {
      if (choice.disposition === "expired") return { status: "expired" };
      if (choice.disposition !== "pending" || !choice.dueAt)
        return { status: "invalid" };
      const dueAt = choice.dueAt;
      const match = existing.find(
        (row) => row.dueAt.getTime() === dueAt.getTime(),
      );
      if (match?.cancelledAt || match?.expiredAt)
        return { status: "state-conflict" };
      if (!match)
        pending.push({
          ...scope,
          id: randomUUID(),
          timeZone,
          dueAt,
          confirmedAt: now,
        });
    }
    if (existing.filter((row) => !row.cancelledAt).length + pending.length > 20)
      return { status: "too-many" };
    const finalActor = await authenticateAccessToken(tx, token, clock);
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const confirmedAt = clock();
    if (choices.some((row) => row.dueAt && row.dueAt <= confirmedAt))
      return { status: "expired" };
    if (!pending.length) return { status: "replayed" };
    await tx.civilReminder.createMany({
      data: pending.map((row) => ({ ...row, confirmedAt })),
    });
    return { status: "created" };
  });
}

export async function listCivilReminders(
  db: PrismaClient,
  token: unknown,
  id: unknown,
  clock: () => Date,
) {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) return { status: "invalid" as const };
  return db.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const ownerId = actor.userId,
      appointmentId = parsed.data;
    const [appointment] = await tx.$queryRaw<Array<{ version: number }>>`
      SELECT version FROM civil_appointments WHERE id=${appointmentId}::uuid AND owner_id=${ownerId}::uuid
      AND deleted_at IS NULL AND cancelled_at IS NULL AND completed_at IS NULL FOR SHARE`;
    if (!appointment) return { status: "not-found" as const };
    const items = await tx.civilReminder.findMany({
      where: {
        ownerId,
        appointmentId,
        revision: appointment.version,
        cancelledAt: null,
        expiredAt: null,
        dueAt: { gt: clock() },
        confirmedAt: { lte: clock() },
        attempts: { none: {} },
      },
      select: { id: true, revision: true, dueAt: true, timeZone: true },
      orderBy: { dueAt: "asc" },
    });
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const now = clock();
    return {
      status: "ok" as const,
      items: items.filter((row) => row.dueAt > now),
    };
  });
}

// Recovery records expired choices without replaying them or calling a provider.
export async function expireCivilReminders(
  db: PrismaClient,
  clock: () => Date,
) {
  return mutateCollaboration<{ status: "ok"; count: number }>(
    db,
    async (tx, admit) => {
      await admit();
      const now = clock();
      const count = await tx.$executeRaw`
      UPDATE civil_reminders SET expired_at=${now}
      WHERE id IN (SELECT r.id FROM civil_reminders r
        WHERE r.expired_at IS NULL AND r.cancelled_at IS NULL AND r.due_at<=${now}
          AND NOT EXISTS (SELECT 1 FROM reminder_delivery_attempts d WHERE d.civil_reminder_id=r.id)
        ORDER BY r.due_at,r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED)`;
      return { status: "ok", count };
    },
  );
}

/** A civil reminder belongs only to its owner. Use the same appointment
 * lock and original occurrence zone as creation and cancellation. */
export async function lockCivilDelivery(
  tx: Prisma.TransactionClient,
  civilReminderId: string,
  sessionId: string,
  now: Date,
) {
  const [session] = await tx.$queryRaw<
    Array<{ user_id: string; expires_at: Date }>
  >`
    SELECT user_id,expires_at FROM auth_sessions WHERE id=${sessionId}::uuid
      AND revoked_at IS NULL AND expires_at>${now} FOR UPDATE`;
  if (!session) return null;
  const scope = await tx.civilReminder.findFirst({
    where: { id: civilReminderId, ownerId: session.user_id },
    select: { appointmentId: true },
  });
  if (!scope) return null;
  const appointment = await lockAppointment(
    tx,
    session.user_id,
    scope.appointmentId,
  );
  if (
    !appointment ||
    appointment.cancelledAt ||
    appointment.deletedAt ||
    appointment.completedAt
  )
    return null;
  const [row] = await tx.$queryRaw<Array<{ due_at: Date; time_zone: string }>>`
    SELECT due_at,time_zone FROM civil_reminders
    WHERE id=${civilReminderId}::uuid AND owner_id=${session.user_id}::uuid
      AND appointment_id=${scope.appointmentId}::uuid AND revision=${appointment.version}
      AND expired_at IS NULL AND cancelled_at IS NULL AND confirmed_at<=${now}
      AND to_char(due_at AT TIME ZONE time_zone,'YYYY-MM-DD')=${appointment.startDate}
    FOR UPDATE`;
  if (
    !row ||
    (appointment.recurring && appointment.zone !== row.time_zone) ||
    session.expires_at <= row.due_at
  )
    return null;
  const [credential] = await tx.$queryRaw<Array<{ user_id: string }>>`
    SELECT user_id FROM user_credentials WHERE user_id=${session.user_id}::uuid
      AND verified_at<=${now} FOR SHARE`;
  if (!credential) return null;
  return {
    dueAt: row.due_at,
    consentBy: now,
    validUntil: session.expires_at.getTime(),
    attemptedAt: null,
  };
}
