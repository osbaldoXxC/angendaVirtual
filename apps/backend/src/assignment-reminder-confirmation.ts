import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const bodySchema = z
  .strictObject({
    assignmentId: id,
    requestKey: id,
    revision: z.number().int().positive().max(2147483647),
    customOffsetMs: z
      .array(z.number().int().min(60000).max(31536000000))
      .max(20)
      .refine((values) => new Set(values).size === values.length)
      .transform((values) => [...values].sort((a, b) => a - b)),
    mode: z.enum(["CONFIGURE", "NONE", "KEEP"]).default("CONFIGURE"),
    observedReminders: z
      .array(
        z.strictObject({
          id,
          dueAt: z
            .string()
            .refine((value) => Number.isFinite(Date.parse(value))),
        }),
      )
      .max(20)
      .refine(
        (values) =>
          new Set(values.map((value) => value.id)).size === values.length,
      )
      .transform((values) =>
        [...values].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      )
      .optional(),
    confirmed: z.literal(true),
  })
  .refine((value) =>
    value.mode === "CONFIGURE"
      ? !value.observedReminders?.length
      : value.customOffsetMs.length === 0 &&
        (value.mode === "KEEP"
          ? !!value.observedReminders?.length
          : !value.observedReminders?.length),
  );
class ConfirmationExpired extends Error {}

/** Pending decisions are visible only to the current owner, not the assignee. */
export async function listAssignmentReminderConfirmations(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: unknown,
  clock: () => Date,
) {
  const target = id.safeParse(appointmentId);
  if (!target.success) return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [appointment] = await tx.$queryRaw<Array<{ version: number }>>`
      SELECT version FROM timed_appointments WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid AND deleted_at IS NULL FOR SHARE
    `;
    if (!appointment) return { status: "not-found" as const };
    const rows = await tx.$queryRaw<
      Array<{ assignment_id: string; assignee_id: string }>
    >`
      SELECT x.id AS assignment_id, x.assignee_id FROM assignment_reminder_confirmations p
      JOIN appointment_assignments x ON x.id = p.assignment_id AND x.owner_id = p.owner_id AND x.appointment_id = p.appointment_id
      LEFT JOIN owner_assistant_links l ON l.owner_id = x.owner_id AND l.assistant_id = x.assignee_id
      WHERE p.owner_id = ${actor.userId}::uuid AND p.appointment_id = ${target.data}::uuid AND p.confirmed_at IS NULL
        AND x.removed_at IS NULL AND x.completed_at IS NULL AND (x.assignee_id = p.owner_id OR (l.status = 'ACTIVE' AND l.revision = x.link_revision))
      ORDER BY x.id LIMIT 101 FOR SHARE OF p, x
    `;
    const items = [];
    for (const row of rows) {
      const reminders = await tx.$queryRaw<Array<{ id: string; due_at: Date }>>`
        SELECT id, due_at FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${target.data}::uuid
          AND recipient_id = ${row.assignee_id}::uuid AND cancelled_at IS NULL AND processed_at IS NULL ORDER BY id LIMIT 21 FOR SHARE
      `;
      if (reminders.length > 20) return { status: "unavailable" as const };
      items.push({
        assignmentId: row.assignment_id,
        assigneeId: row.assignee_id,
        reminders: reminders.map((r) => ({ id: r.id, dueAt: r.due_at })),
      });
    }
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    // Fail closed rather than silently omit pending owner decisions.
    if (rows.length > 100) return { status: "unavailable" as const };
    return { status: "ok" as const, revision: appointment.version, items };
  });
}

/** Explicit owner confirmation schedules only this assignment's reminders. */
export async function confirmAssignmentReminders(
  prisma: PrismaClient,
  token: unknown,
  body: unknown,
  clock: () => Date,
) {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" as const };
  const input = parsed.data,
    digest = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const { mode: _mode, ...legacyInput } = input;
  const legacyDigest = createHash("sha256")
    .update(JSON.stringify(legacyInput))
    .digest("hex");
  const isLegacyInput =
    !!body &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    !("mode" in body);
  try {
    return await mutateCollaboration(prisma, async (tx, admit) => {
      const actor = await authenticateAccessToken(tx, token, clock);
      if (!actor) return { status: "unauthorized" as const };
      const [calendar] = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
      if (!calendar) return { status: "not-found" as const };
      await admit();
      const [prior] = await tx.$queryRaw<
        Array<{ assignment_id: string; payload_digest: string }>
      >`
      SELECT assignment_id, payload_digest FROM assignment_reminder_confirmations WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid FOR UPDATE
    `;
      if (prior) {
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        return prior.assignment_id === input.assignmentId &&
          (prior.payload_digest === digest ||
            (isLegacyInput &&
              input.mode === "CONFIGURE" &&
              prior.payload_digest === legacyDigest))
          ? { status: "replayed" as const, mode: input.mode }
          : { status: "idempotency-conflict" as const };
      }
      const [scope] = await tx.$queryRaw<
        Array<{ appointment_id: string; assignee_id: string }>
      >`
      SELECT x.appointment_id, x.assignee_id FROM assignment_reminder_confirmations p
      JOIN appointment_assignments x ON x.id = p.assignment_id AND x.owner_id = p.owner_id AND x.appointment_id = p.appointment_id
      WHERE p.owner_id = ${actor.userId}::uuid AND p.assignment_id = ${input.assignmentId}::uuid
    `;
      if (!scope) return { status: "not-found" as const };
      const [link] =
        scope.assignee_id === actor.userId
          ? []
          : await tx.$queryRaw<Array<{ status: string; revision: number }>>`
      SELECT status::text AS status, revision FROM owner_assistant_links WHERE owner_id = ${actor.userId}::uuid AND assistant_id = ${scope.assignee_id}::uuid FOR UPDATE
    `;
      const [appointment] = await tx.$queryRaw<
        Array<{
          version: number;
          visibility: string;
          starts_at: Date;
          deleted_at: Date | null;
          cancelled_at: Date | null;
          completed_at: Date | null;
        }>
      >`
      SELECT version, visibility, starts_at, deleted_at, cancelled_at, completed_at FROM timed_appointments
      WHERE owner_id = ${actor.userId}::uuid AND id = ${scope.appointment_id}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${scope.assignee_id}::uuid) FOR UPDATE
    `;
      const [assignment] = await tx.$queryRaw<
        Array<{
          link_revision: number | null;
          removed_at: Date | null;
          completed_at: Date | null;
          created_at: Date;
        }>
      >`
      SELECT link_revision, removed_at, completed_at, created_at FROM appointment_assignments WHERE id = ${input.assignmentId}::uuid
        AND owner_id = ${actor.userId}::uuid AND appointment_id = ${scope.appointment_id}::uuid AND assignee_id = ${scope.assignee_id}::uuid FOR UPDATE
    `;
      const [pending] = await tx.$queryRaw<
        Array<{ confirmed_at: Date | null }>
      >`
      SELECT confirmed_at FROM assignment_reminder_confirmations WHERE assignment_id = ${input.assignmentId}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
      if (
        !appointment ||
        !assignment ||
        !pending ||
        assignment.removed_at ||
        assignment.completed_at ||
        (scope.assignee_id !== actor.userId &&
          (!link ||
            link.status !== "ACTIVE" ||
            link.revision !== assignment.link_revision ||
            appointment.visibility !== "SHARED"))
      )
        return { status: "not-found" as const };
      if (pending.confirmed_at)
        return { status: "already-configured" as const };
      if (appointment.version !== input.revision)
        return { status: "version-conflict" as const };
      if (
        appointment.deleted_at ||
        appointment.cancelled_at ||
        appointment.completed_at
      )
        return { status: "unavailable" as const };
      // Historical personal preferences/reminders must never be silently reactivated on reassignment.
      const [oldPrefs] = await tx.$queryRaw<
        Array<{ id: number }>
      >`SELECT 1 AS id FROM appointment_reminder_preferences WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${scope.appointment_id}::uuid AND recipient_id = ${scope.assignee_id}::uuid LIMIT 1`;
      const [oldReminders] = await tx.$queryRaw<
        Array<{ id: number }>
      >`SELECT 1 AS id FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${scope.appointment_id}::uuid AND recipient_id = ${scope.assignee_id}::uuid LIMIT 1`;
      if (input.mode === "CONFIGURE" && (oldPrefs || oldReminders))
        return { status: "already-configured" as const };
      if (input.mode === "NONE") {
        const [active] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${scope.appointment_id}::uuid
          AND recipient_id = ${scope.assignee_id}::uuid AND cancelled_at IS NULL AND processed_at IS NULL LIMIT 1 FOR UPDATE
      `;
        if (active) return { status: "already-configured" as const };
      }
      let keptDue: Date[] = [],
        keptConfirmed: Date[] = [];
      if (input.mode === "KEEP") {
        await tx.$queryRaw`SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
        WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${scope.appointment_id}::uuid AND r.recipient_id = ${scope.assignee_id}::uuid
          AND r.cancelled_at IS NULL AND r.processed_at IS NULL ORDER BY o.id FOR UPDATE OF o`;
        const active = await tx.$queryRaw<
          Array<{
            id: string;
            revision: number;
            due_at: Date;
            created_at: Date;
            confirmed_at: Date | null;
            outbox_id: string | null;
            dispatched_at: Date | null;
            cancelled_at: Date | null;
            delivery_attempted_at: Date | null;
          }>
        >`
        SELECT r.id, r.revision, r.due_at, r.created_at, r.confirmed_at, o.id AS outbox_id, o.dispatched_at, o.cancelled_at, o.delivery_attempted_at
        FROM scheduled_reminders r LEFT JOIN reminder_outbox o ON o.reminder_id = r.id
        WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${scope.appointment_id}::uuid AND r.recipient_id = ${scope.assignee_id}::uuid
          AND r.cancelled_at IS NULL AND r.processed_at IS NULL ORDER BY r.id LIMIT 21 FOR UPDATE OF r`;
        if (
          !input.observedReminders ||
          active.length !== input.observedReminders.length ||
          active.length > 20 ||
          active.some(
            (row, index) =>
              row.id !== input.observedReminders![index].id ||
              row.due_at.getTime() !==
                Date.parse(input.observedReminders![index].dueAt) ||
              row.revision !== input.revision ||
              (scope.assignee_id !== actor.userId &&
                row.created_at < assignment.created_at) ||
              !row.confirmed_at ||
              !row.outbox_id ||
              row.dispatched_at ||
              row.cancelled_at ||
              row.delivery_attempted_at,
          )
        )
          return { status: "version-conflict" as const };
        keptDue = active.map((row) => row.due_at);
        keptConfirmed = active.map((row) => row.confirmed_at!);
      }
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${scope.assignee_id}::uuid FOR UPDATE`;
      const general =
        input.mode !== "CONFIGURE"
          ? []
          : await tx.$queryRaw<
              Array<{ offset_ms: bigint }>
            >`SELECT offset_ms FROM general_reminder_preferences WHERE user_id = ${scope.assignee_id}::uuid ORDER BY offset_ms`;
      const offsets = [
        ...new Set([
          ...general.map((row) => Number(row.offset_ms)),
          ...input.customOffsetMs,
        ]),
      ];
      if (offsets.length > 20) return { status: "too-many" as const };
      const due = offsets.map(
        (offset) => new Date(appointment.starts_at.getTime() - offset),
      );
      const current = await authenticateAccessToken(tx, token, clock),
        now = clock();
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      if (
        appointment.starts_at <= now ||
        keptConfirmed.some((time) => time > now) ||
        [...due, ...keptDue].some((time) => time <= now)
      )
        return { status: "unavailable" as const };
      for (const offset of input.customOffsetMs)
        await tx.$executeRaw`
      INSERT INTO appointment_reminder_preferences (owner_id, appointment_id, recipient_id, offset_ms, confirmed_at)
      VALUES (${actor.userId}::uuid, ${scope.appointment_id}::uuid, ${scope.assignee_id}::uuid, ${BigInt(offset)}, ${now})
    `;
      for (const at of due) {
        const reminder = randomUUID();
        await tx.$executeRaw`INSERT INTO scheduled_reminders (id, owner_id, appointment_id, revision, recipient_id, due_at, created_at, confirmed_at)
        VALUES (${reminder}::uuid, ${actor.userId}::uuid, ${scope.appointment_id}::uuid, ${input.revision}, ${scope.assignee_id}::uuid, ${at}, ${now}, ${now})`;
        await tx.$executeRaw`INSERT INTO reminder_outbox (id, reminder_id, created_at) VALUES (${randomUUID()}::uuid, ${reminder}::uuid, ${now})`;
      }
      await tx.$executeRaw`UPDATE assignment_reminder_confirmations SET confirmed_at = ${now}, request_key = ${input.requestKey}::uuid, payload_digest = ${digest}, decision = ${input.mode}, observed_reminders = ${input.mode === "KEEP" ? JSON.stringify(input.observedReminders) : null}::jsonb
      WHERE assignment_id = ${input.assignmentId}::uuid AND owner_id = ${actor.userId}::uuid AND confirmed_at IS NULL`;
      // Throw to roll back all effects if authority or any scheduled instant
      // expires while the transaction is writing.
      const finalActor = await authenticateAccessToken(tx, token, clock),
        finalNow = clock();
      if (
        !finalActor ||
        finalActor.sessionId !== actor.sessionId ||
        !(finalNow instanceof Date) ||
        !Number.isFinite(finalNow.getTime()) ||
        finalNow < now ||
        appointment.starts_at <= finalNow ||
        [...due, ...keptDue].some((at) => at <= finalNow)
      )
        throw new ConfirmationExpired();
      return { status: "created" as const, mode: input.mode };
    });
  } catch (error) {
    if (error instanceof ConfirmationExpired)
      return { status: "unavailable" as const };
    throw error;
  }
}
