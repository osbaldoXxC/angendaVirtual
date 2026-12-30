import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";
import { civilReminderAnchor } from "./civil-temporal.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const createInput = z.strictObject({
  appointmentId: id,
  recipientId: id,
  revision: z.number().int().positive().max(2147483647),
  customOffsetMs: z.array(z.number().int().min(60000).max(31536000000)),
  confirmed: z.literal(true),
});
const cancelInput = z.strictObject({ reminderId: id });
type Result = {
  status:
    | "created"
    | "cancelled"
    | "invalid"
    | "unauthorized"
    | "not-found"
    | "unavailable"
    | "version-conflict"
    | "too-many"
    | "already-configured";
};

type PendingReminder = Readonly<{
  recipientId: string;
  dueAt: Date;
}>;

type ReminderDisposition = "pending" | "expired" | "withdrawn" | "invalid-time";

/** Classifies a local snapshot scoped to one owner, appointment and revision. */
export function classifyPendingReminders(
  reminders: readonly PendingReminder[],
  currentRecipientIds: ReadonlySet<string>,
  now: Date,
): Array<PendingReminder & { disposition: ReminderDisposition }> {
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) throw new RangeError("Invalid reminder clock");

  const seen = new Set<string>();
  const outcomes: Array<
    PendingReminder & { disposition: ReminderDisposition }
  > = [];
  for (const reminder of reminders) {
    const dueMs = reminder.dueAt.getTime();
    if (!Number.isFinite(dueMs)) {
      outcomes.push({ ...reminder, disposition: "invalid-time" });
      continue;
    }

    const key = JSON.stringify([reminder.recipientId, dueMs]);
    if (seen.has(key)) continue;
    seen.add(key);

    let disposition: ReminderDisposition = "pending";
    if (!currentRecipientIds.has(reminder.recipientId))
      disposition = "withdrawn";
    else if (dueMs <= nowMs) disposition = "expired";
    outcomes.push({ ...reminder, disposition });
  }
  return outcomes;
}

type ReminderRevision = Readonly<{
  version: number;
  cancelledAt: Date | null;
  deletedAt: Date | null;
  completedAt: Date | null;
}>;

function activeRevision(current: ReminderRevision, scheduledRevision: number) {
  return (
    Number.isSafeInteger(scheduledRevision) &&
    scheduledRevision > 0 &&
    scheduledRevision === current.version &&
    current.cancelledAt === null &&
    current.deletedAt === null &&
    current.completedAt === null
  );
}

/** Civil appointments have no start instant. Resolve each chosen time on
 * the initial civil date, never against midnight or the host time zone. */
export function reconcileCivilReminders(
  reminders: readonly { recipientId: string; anchor?: string | null }[],
  scheduledRevision: number,
  current: (ReminderRevision & { startDate: string; timeZone: string }) | null,
  currentRecipientIds: ReadonlySet<string>,
  now: Date,
) {
  if (!Number.isFinite(now.getTime()))
    throw new RangeError("Invalid reminder clock");
  const rows: Array<{
    recipientId: string;
    dueAt: Date | null;
    disposition: "pending" | "expired" | "choice-required" | "withdrawn";
  }> = [];
  const seen = new Set<string>();
  for (const { recipientId, anchor } of reminders) {
    if (
      !current ||
      !activeRevision(current, scheduledRevision) ||
      !currentRecipientIds.has(recipientId)
    ) {
      rows.push({ recipientId, dueAt: null, disposition: "withdrawn" });
      continue;
    }
    const result = civilReminderAnchor(
      { date: current.startDate, timeZone: current.timeZone, anchor },
      now,
    );
    if (result.status === "choice-required") {
      rows.push({ recipientId, dueAt: null, disposition: result.status });
      continue;
    }
    const key = JSON.stringify([recipientId, result.instant.getTime()]);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      recipientId,
      dueAt: result.instant,
      disposition: result.status === "ready" ? "pending" : "expired",
    });
  }
  return rows;
}

/** Reconcile one revision after an interruption. This never authorizes delivery. */
export function reconcilePendingReminders(
  reminders: readonly PendingReminder[],
  scheduledRevision: number,
  current: (ReminderRevision & { startsAt: Date }) | null,
  currentRecipientIds: ReadonlySet<string>,
  now: Date,
) {
  const rows = classifyPendingReminders(reminders, currentRecipientIds, now);
  const startsAt = current?.startsAt.getTime();
  const eligible =
    current !== null &&
    activeRevision(current, scheduledRevision) &&
    startsAt !== undefined &&
    startsAt > now.getTime();
  return rows.map(({ recipientId, dueAt, disposition }) => ({
    recipientId,
    dueAt: new Date(dueAt.getTime()),
    disposition:
      disposition === "pending" && (!eligible || dueAt.getTime() >= startsAt)
        ? ("withdrawn" as const)
        : disposition,
  }));
}

/**
 * Creates confirmed initial reminders for a currently authorized recipient.
 * No transport worker is enabled. Vencidos, changing recipients, and
 * reactivating cancelled reminders remain unavailable until specified.
 */
export async function createConfirmedReminders(
  prisma: PrismaClient,
  accessToken: unknown,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const parsed = createInput.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const input = parsed.data;
  return mutateCollaboration<Result>(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!calendar) return { status: "not-found" };
    let recipientLinkRevision: number | null = null;
    if (input.recipientId !== actor.userId) {
      const [link] = await tx.$queryRaw<
        Array<{ status: string; revision: number }>
      >`
        SELECT status::text AS status, revision FROM owner_assistant_links
        WHERE owner_id = ${actor.userId}::uuid AND assistant_id = ${input.recipientId}::uuid FOR UPDATE
      `;
      if (!link || link.status !== "ACTIVE") return { status: "not-found" };
      recipientLinkRevision = link.revision;
    }
    const [appointment] = await tx.$queryRaw<
      Array<{
        version: number;
        visibility: string;
        starts_at: Date;
        cancelled_at: Date | null;
        deleted_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT version, visibility, starts_at, cancelled_at, deleted_at, completed_at FROM timed_appointments
      WHERE id = ${input.appointmentId}::uuid AND owner_id = ${actor.userId}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${input.recipientId}::uuid) FOR UPDATE
    `;
    if (!appointment) return { status: "not-found" };
    if (input.recipientId !== actor.userId) {
      const [assignment] = await tx.$queryRaw<
        Array<{
          id: string;
          completed_at: Date | null;
          link_revision: number | null;
        }>
      >`
        SELECT id, completed_at, link_revision FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${input.appointmentId}::uuid AND assignee_id = ${input.recipientId}::uuid
          AND removed_at IS NULL FOR UPDATE
      `;
      if (
        !assignment ||
        assignment.completed_at ||
        assignment.link_revision !== recipientLinkRevision ||
        appointment.visibility !== "SHARED"
      )
        return { status: "not-found" };
    }
    const [pendingConfirmation] = await tx.$queryRaw<
      Array<{ assignment_id: string }>
    >`
      SELECT p.assignment_id FROM assignment_reminder_confirmations p JOIN appointment_assignments x ON x.id = p.assignment_id
      WHERE p.owner_id = ${actor.userId}::uuid AND p.appointment_id = ${input.appointmentId}::uuid
        AND x.assignee_id = ${input.recipientId}::uuid AND x.removed_at IS NULL FOR UPDATE OF p
    `;
    if (pendingConfirmation) return { status: "unavailable" };
    await admit();
    const [batch] = await tx.$queryRaw<
      Array<{ request_key: string }>
    >`SELECT request_key FROM initial_reminder_batches WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${input.appointmentId}::uuid AND revision = ${input.revision}`;
    if (batch) return { status: "already-configured" };
    // Serialize even an empty general-preference set against future updates.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${input.recipientId}::uuid FOR UPDATE`;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    const now = clock();
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (appointment.version !== input.revision)
      return { status: "version-conflict" };
    if (
      appointment.cancelled_at ||
      appointment.deleted_at ||
      appointment.completed_at ||
      appointment.starts_at <= now
    )
      return { status: "unavailable" };
    const general = await tx.$queryRaw<Array<{ offset_ms: bigint }>>`
      SELECT offset_ms FROM general_reminder_preferences WHERE user_id = ${input.recipientId}::uuid ORDER BY offset_ms
    `;
    const offsets = [
      ...new Set([
        ...general.map((row) => Number(row.offset_ms)),
        ...input.customOffsetMs,
      ]),
    ];
    if (offsets.length > 20) return { status: "too-many" };
    const instants = offsets.map(
      (offset) => new Date(appointment.starts_at.getTime() - offset),
    );
    if (instants.some((due) => due <= now)) return { status: "unavailable" };
    const previous = await tx.$queryRaw<
      Array<{
        due_at: Date;
        cancelled_at: Date | null;
        processed_at: Date | null;
      }>
    >`
      SELECT due_at, cancelled_at, processed_at FROM scheduled_reminders
      WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${input.appointmentId}::uuid
        AND recipient_id = ${input.recipientId}::uuid AND revision = ${input.revision} FOR UPDATE
    `;
    const requested = new Set(instants.map((due) => due.getTime()));
    if (
      previous.some(
        (row) =>
          !requested.has(row.due_at.getTime()) ||
          row.cancelled_at ||
          row.processed_at,
      )
    )
      return { status: "unavailable" };
    const finalActor = await authenticateAccessToken(tx, accessToken, clock);
    const committedAt = clock();
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (
      appointment.starts_at <= committedAt ||
      instants.some((due) => due <= committedAt)
    )
      return { status: "unavailable" };
    for (const offset of new Set(input.customOffsetMs))
      await tx.$executeRaw`
      INSERT INTO appointment_reminder_preferences (owner_id, appointment_id, recipient_id, offset_ms, confirmed_at)
      VALUES (${actor.userId}::uuid, ${input.appointmentId}::uuid, ${input.recipientId}::uuid, ${BigInt(offset)}, ${committedAt})
      ON CONFLICT DO NOTHING
    `;
    const existing = new Set(previous.map((row) => row.due_at.getTime()));
    for (const due of instants) {
      if (existing.has(due.getTime())) continue;
      const reminderId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO scheduled_reminders (id, owner_id, appointment_id, revision, recipient_id, due_at, created_at, confirmed_at)
        VALUES (${reminderId}::uuid, ${actor.userId}::uuid, ${input.appointmentId}::uuid, ${input.revision}, ${input.recipientId}::uuid, ${due}, ${committedAt}, ${committedAt})
      `;
      await tx.$executeRaw`
        INSERT INTO reminder_outbox (id, reminder_id, created_at) VALUES (${randomUUID()}::uuid, ${reminderId}::uuid, ${committedAt})
      `;
    }
    return { status: "created" };
  });
}

/** Cancels only the owner's pending logical reminder and its pending outbox. */
export async function cancelOwnedReminder(
  prisma: PrismaClient,
  accessToken: unknown,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const parsed = cancelInput.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  return mutateCollaboration<Result>(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" };
    const [reminder] = await tx.$queryRaw<
      Array<{
        id: string;
        processed_at: Date | null;
        cancelled_at: Date | null;
      }>
    >`
      SELECT id, processed_at, cancelled_at FROM scheduled_reminders
      WHERE id = ${parsed.data.reminderId}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!reminder) return { status: "not-found" };
    await admit();
    const [outbox] = await tx.$queryRaw<
      Array<{ dispatched_at: Date | null; delivery_attempted_at: Date | null }>
    >`
      SELECT dispatched_at, delivery_attempted_at FROM reminder_outbox WHERE reminder_id = ${reminder.id}::uuid FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    // An attempted delivery can have succeeded without acknowledgement. Do not
    // report it as cancelled until that outcome is reconciled.
    if (
      reminder.processed_at ||
      outbox?.dispatched_at ||
      outbox?.delivery_attempted_at
    )
      return { status: "unavailable" };
    const now = clock();
    await tx.$executeRaw`UPDATE reminder_outbox SET cancelled_at = ${now} WHERE reminder_id = ${reminder.id}::uuid AND cancelled_at IS NULL AND dispatched_at IS NULL`;
    await tx.$executeRaw`UPDATE scheduled_reminders SET cancelled_at = ${now} WHERE id = ${reminder.id}::uuid AND cancelled_at IS NULL AND processed_at IS NULL`;
    return { status: "cancelled" };
  });
}
