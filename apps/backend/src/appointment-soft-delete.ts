import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { runAgendaMutation } from "./calendar-repository.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const bodySchema = z.strictObject({
  requestKey: id,
  baseVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
  overlapConfirmation: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  impactToken: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});
const RETENTION = 90 * 24 * 60 * 60_000;
type Result =
  | { status: "applied" | "replayed"; version: number }
  | { status: "overlap"; confirmationToken: string }
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "not-found"
        | "unavailable"
        | "version-conflict"
        | "state-conflict"
        | "idempotency-conflict";
    };

type Assignment = {
  id: string;
  assignee_id: string;
  completed_at: Date | null;
};
function impact(
  ownerId: string,
  appointmentId: string,
  version: number,
  assignments: Assignment[],
) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        ownerId,
        appointmentId,
        version,
        assignments: assignments.map((a) => [
          a.id,
          a.assignee_id,
          a.completed_at?.toISOString() ?? null,
        ]),
      }),
    )
    .digest("hex");
}

/** Owner-only, non-mutating description; confirmation is checked again under locks. */
export async function previewAppointmentDeletion(
  prisma: PrismaClient,
  accessToken: unknown,
  appointmentId: string,
  clock: () => Date,
) {
  const target = id.safeParse(appointmentId);
  if (!target.success) return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    const [row] = await tx.$queryRaw<
      Array<{ version: number; deleted_at: Date | null }>
    >`
      SELECT version, deleted_at FROM timed_appointments WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!row || row.deleted_at) return { status: "not-found" as const };
    const assignments = await tx.$queryRaw<Assignment[]>`
      SELECT id, assignee_id, completed_at FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${target.data}::uuid AND removed_at IS NULL ORDER BY id FOR UPDATE`;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    return {
      status: "ok" as const,
      version: row.version,
      assignments: assignments.map((a) => ({
        id: a.id,
        assigneeId: a.assignee_id,
        completed: a.completed_at !== null,
      })),
      impactToken: impact(actor.userId, target.data, row.version, assignments),
    };
  });
}

/** Owner-only logical deletion/restoration; this never performs physical purge. */
export async function changeAppointmentDeletion(
  prisma: PrismaClient,
  accessToken: unknown,
  appointmentId: string,
  action: "DELETE" | "RESTORE",
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const target = id.safeParse(appointmentId),
    parsed = bodySchema.safeParse(body);
  if (!target.success || !parsed.success) return { status: "invalid" };
  const { requestKey, baseVersion, overlapConfirmation } = parsed.data;
  if (action === "DELETE" && overlapConfirmation) return { status: "invalid" };
  const digest = createHash("sha256")
    .update(
      JSON.stringify({ appointmentId: target.data, action, ...parsed.data }),
    )
    .digest("hex");
  return runAgendaMutation<Result>(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" };
    const [appointment] = await tx.$queryRaw<
      Array<{
        version: number;
        starts_at: Date;
        ends_at: Date | null;
        visibility: string;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT version, starts_at, ends_at, visibility, deleted_at, cancelled_at, completed_at FROM timed_appointments
      WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!appointment) return { status: "not-found" };
    await admit();
    const [prior] = await tx.$queryRaw<
      Array<{
        operation: string;
        payload_digest: string;
        result_version: number;
      }>
    >`
      SELECT operation, payload_digest, result_version FROM timed_appointment_mutation_receipts
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${requestKey}::uuid
    `;
    if (prior) {
      const current = await authenticateAccessToken(tx, accessToken, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" };
      return prior.operation === action && prior.payload_digest === digest
        ? { status: "replayed", version: prior.result_version }
        : { status: "idempotency-conflict" };
    }
    const assignments = await tx.$queryRaw<Assignment[]>`
      SELECT id, assignee_id, completed_at FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${target.data}::uuid AND removed_at IS NULL ORDER BY id FOR UPDATE
    `;
    const pending = await tx.$queryRaw<Array<{ id: string; expires_at: Date }>>`
      SELECT id, expires_at FROM appointment_change_requests WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${target.data}::uuid AND status = 'PENDING' ORDER BY id FOR UPDATE
    `;
    await tx.$queryRaw`
      SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
        AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL ORDER BY o.id FOR UPDATE OF o
    `;
    await tx.$queryRaw`
      SELECT id FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${target.data}::uuid
        AND cancelled_at IS NULL AND processed_at IS NULL ORDER BY id FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    let now = clock();
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (appointment.version !== baseVersion)
      return { status: "version-conflict" };
    if (
      pending.some((request) => request.expires_at > now) ||
      (action === "RESTORE" && assignments.length > 0) ||
      (action === "DELETE" && assignments.some((a) => a.completed_at !== null))
    )
      return { status: "unavailable" };
    if (
      action === "DELETE" &&
      assignments.length &&
      parsed.data.impactToken !==
        impact(actor.userId, target.data, appointment.version, assignments)
    )
      return { status: "version-conflict" };
    if (action === "DELETE" && appointment.deleted_at !== null)
      return { status: "state-conflict" };
    if (action === "RESTORE") {
      if (!appointment.deleted_at) return { status: "state-conflict" };
      const age = now.getTime() - appointment.deleted_at.getTime();
      if (age < 0 || age >= RETENTION || appointment.visibility !== "PRIVATE")
        return { status: "unavailable" };
      // A legacy tombstone with active delivery state must be reconciled
      // before it can become readable again.
      const [live] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT r.id FROM scheduled_reminders r LEFT JOIN reminder_outbox o ON o.reminder_id = r.id
        WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
          AND ((r.cancelled_at IS NULL AND r.processed_at IS NULL)
            OR (o.id IS NOT NULL AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL))
        LIMIT 1
      `;
      if (live) return { status: "unavailable" };
      const overlaps = await tx.$queryRaw<
        Array<{ kind: string; id: string; version: number }>
      >`
        SELECT 'timed' AS kind,id,version FROM timed_appointments WHERE owner_id = ${actor.userId}::uuid AND id <> ${target.data}::uuid
          AND deleted_at IS NULL AND cancelled_at IS NULL AND (
            (ends_at IS NULL AND ${appointment.ends_at}::timestamptz IS NULL AND starts_at = ${appointment.starts_at}) OR
            (ends_at IS NULL AND ${appointment.ends_at}::timestamptz IS NOT NULL AND starts_at >= ${appointment.starts_at} AND starts_at < ${appointment.ends_at}) OR
            (ends_at IS NOT NULL AND ${appointment.ends_at}::timestamptz IS NULL AND ${appointment.starts_at} >= starts_at AND ${appointment.starts_at} < ends_at) OR
            (ends_at IS NOT NULL AND ${appointment.ends_at}::timestamptz IS NOT NULL AND starts_at < ${appointment.ends_at} AND ends_at > ${appointment.starts_at})
          )
        UNION ALL
        SELECT 'civil' AS kind,c.id,c.version FROM civil_appointments c
        WHERE c.owner_id = ${actor.userId}::uuid AND c.deleted_at IS NULL AND c.cancelled_at IS NULL
          AND ${appointment.starts_at}::timestamptz < ((COALESCE(c.end_date,c.start_date+1)::timestamp + interval '14 hours') AT TIME ZONE 'UTC')
          AND ((${appointment.ends_at}::timestamptz IS NULL AND ${appointment.starts_at} >= ((c.start_date::timestamp - interval '14 hours') AT TIME ZONE 'UTC'))
            OR ${appointment.ends_at}::timestamptz > ((c.start_date::timestamp - interval '14 hours') AT TIME ZONE 'UTC'))
        ORDER BY kind,id
      `;
      if (
        !appointment.completed_at &&
        !appointment.cancelled_at &&
        overlaps.length
      ) {
        const confirmationToken = createHash("sha256")
          .update(
            JSON.stringify([
              "restore-timed-v1",
              actor.userId,
              target.data,
              requestKey,
              baseVersion,
              overlaps,
            ]),
          )
          .digest("hex");
        if (confirmationToken !== overlapConfirmation)
          return { status: "overlap", confirmationToken };
      } else if (overlapConfirmation) return { status: "version-conflict" };
    }
    const finalActor = await authenticateAccessToken(tx, accessToken, clock);
    now = clock();
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (
      action === "RESTORE" &&
      appointment.deleted_at &&
      (now.getTime() < appointment.deleted_at.getTime() ||
        now.getTime() - appointment.deleted_at.getTime() >= RETENTION)
    )
      return { status: "unavailable" };
    if (action === "DELETE") {
      // A provider attempt may have succeeded without acknowledgement; never
      // claim pending delivery was cancelled before that outcome is reconciled.
      const [uncertain] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
        WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
          AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL AND o.delivery_attempted_at IS NOT NULL LIMIT 1
      `;
      if (uncertain) return { status: "unavailable" };
      await tx.$executeRaw`
        UPDATE reminder_outbox o SET cancelled_at = ${now} FROM scheduled_reminders r
        WHERE o.reminder_id = r.id AND r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
          AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL
      `;
      await tx.$executeRaw`
        UPDATE scheduled_reminders SET cancelled_at = ${now} WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${target.data}::uuid AND processed_at IS NULL AND cancelled_at IS NULL
      `;
      for (const assignment of assignments) {
        await tx.$executeRaw`UPDATE appointment_assignments SET removed_at = ${now} WHERE id = ${assignment.id}::uuid AND owner_id = ${actor.userId}::uuid AND appointment_id = ${target.data}::uuid AND removed_at IS NULL`;
        await tx.$executeRaw`INSERT INTO appointment_assignment_audit (id, assignment_id, actor_id, operation, occurred_at)
          VALUES (${randomUUID()}::uuid, ${assignment.id}::uuid, ${actor.userId}::uuid, 'REMOVE_ON_DELETE', ${now})`;
      }
    }
    const deletedAt = action === "DELETE" ? now : null;
    await tx.$executeRaw`
      UPDATE timed_appointments SET deleted_at = ${deletedAt}, visibility = ${action === "DELETE" ? "PRIVATE" : appointment.visibility}, version = version + 1
      WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    const version = baseVersion + 1;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_mutation_receipts (owner_id, request_key, appointment_id, operation, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${requestKey}::uuid, ${target.data}::uuid, ${action}, ${digest}, ${version})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${target.data}::uuid, ${actor.userId}::uuid, ${actor.userId}::uuid, ${action}, ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, ${action}, ${now}, to_jsonb(a)
      FROM timed_appointments a WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    return { status: "applied", version };
  });
}
