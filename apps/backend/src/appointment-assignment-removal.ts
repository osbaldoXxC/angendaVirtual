import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const bodySchema = z.strictObject({
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
});
type Result =
  | { status: "removed" | "replayed"; version: number }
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

/** Only the original owner may remove a current responsible person. */
export async function removeAppointmentAssignment(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  assignmentId: string,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const appointment = uuid.safeParse(appointmentId),
    target = uuid.safeParse(assignmentId),
    parsed = bodySchema.safeParse(body);
  if (!appointment.success || !target.success || !parsed.success)
    return { status: "invalid" };
  const { requestKey, baseVersion } = parsed.data;
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        appointmentId: appointment.data,
        assignmentId: target.data,
        operation: "REMOVE_ASSIGNMENT",
        ...parsed.data,
      }),
    )
    .digest("hex");
  return mutateCollaboration<Result>(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!calendar) return { status: "not-found" };
    const links = await tx.$queryRaw<
      Array<{ assistant_id: string; status: string; revision: number }>
    >`
      SELECT l.assistant_id, l.status::text AS status, l.revision FROM owner_assistant_links l
      WHERE l.owner_id = ${actor.userId}::uuid AND l.assistant_id IN (
        SELECT assignee_id FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${appointment.data}::uuid AND removed_at IS NULL
      ) ORDER BY l.assistant_id FOR UPDATE OF l
    `;
    const [row] = await tx.$queryRaw<
      Array<{
        version: number;
        starts_at: Date;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT version, starts_at, deleted_at, cancelled_at, completed_at FROM timed_appointments
      WHERE id = ${appointment.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!row) return { status: "not-found" };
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
      const current = await authenticateAccessToken(tx, token, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" };
      return prior.operation === "REMOVE_ASSIGNMENT" &&
        prior.payload_digest === digest
        ? { status: "replayed", version: prior.result_version }
        : { status: "idempotency-conflict" };
    }
    const assignments = await tx.$queryRaw<
      Array<{
        id: string;
        assignee_id: string;
        link_revision: number | null;
        completed_at: Date | null;
      }>
    >`
      SELECT id, assignee_id, link_revision, completed_at FROM appointment_assignments
      WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${appointment.data}::uuid AND removed_at IS NULL
      ORDER BY id FOR UPDATE
    `;
    const selected = assignments.find(
      (assignment) => assignment.id === target.data,
    );
    if (!selected) return { status: "not-found" };
    await tx.$queryRaw`
      SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointment.data}::uuid
        AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL ORDER BY o.id FOR UPDATE OF o
    `;
    await tx.$queryRaw`
      SELECT id FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${appointment.data}::uuid
        AND processed_at IS NULL AND cancelled_at IS NULL ORDER BY id FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, token, clock);
    const now = clock();
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (row.version !== baseVersion) return { status: "version-conflict" };
    if (
      row.deleted_at ||
      row.cancelled_at ||
      row.completed_at ||
      row.starts_at <= now ||
      assignments.some((a) => a.completed_at !== null)
    )
      return { status: "unavailable" };
    for (const assignment of assignments) {
      if (assignment.assignee_id === actor.userId) continue;
      const link = links.find(
        (item) => item.assistant_id === assignment.assignee_id,
      );
      if (
        !link ||
        link.status !== "ACTIVE" ||
        link.revision !== assignment.link_revision
      )
        return { status: "unavailable" };
    }
    // Do not reinterpret an uncertain or already dispatched delivery as unsent.
    const [uncertain] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT r.id FROM scheduled_reminders r LEFT JOIN reminder_outbox o ON o.reminder_id = r.id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointment.data}::uuid
        AND r.revision = ${baseVersion}
        AND r.cancelled_at IS NULL AND r.processed_at IS NULL
        AND ((o.delivery_attempted_at IS NOT NULL AND o.dispatched_at IS NULL)
          OR (r.recipient_id <> ${selected.assignee_id}::uuid
            AND (o.id IS NULL OR o.dispatched_at IS NOT NULL OR o.cancelled_at IS NOT NULL)))
      LIMIT 1
    `;
    if (uncertain) return { status: "unavailable" };
    const version = baseVersion + 1;
    await tx.$executeRaw`
      UPDATE reminder_outbox o SET cancelled_at = ${now} FROM scheduled_reminders r
      WHERE o.reminder_id = r.id AND r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointment.data}::uuid
        AND r.recipient_id = ${selected.assignee_id}::uuid AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE scheduled_reminders SET cancelled_at = ${now} WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${appointment.data}::uuid AND recipient_id = ${selected.assignee_id}::uuid
        AND processed_at IS NULL AND cancelled_at IS NULL
    `;
    // Existing recipients keep their confirmation and pending logical reminder;
    // invalidate any reservation so a worker cannot use a stale revision.
    await tx.$executeRaw`
      UPDATE reminder_outbox o SET reservation_digest = NULL, reservation_session_id = NULL, reserved_at = NULL, reserved_until = NULL
      FROM scheduled_reminders r WHERE o.reminder_id = r.id AND r.owner_id = ${actor.userId}::uuid
        AND r.appointment_id = ${appointment.data}::uuid AND r.recipient_id <> ${selected.assignee_id}::uuid
        AND r.revision = ${baseVersion} AND r.processed_at IS NULL AND r.cancelled_at IS NULL
        AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL AND o.delivery_attempted_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE scheduled_reminders SET revision = ${version}
      WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${appointment.data}::uuid
        AND recipient_id <> ${selected.assignee_id}::uuid AND revision = ${baseVersion}
        AND processed_at IS NULL AND cancelled_at IS NULL
    `;
    await tx.$executeRaw`UPDATE appointment_assignments SET removed_at = ${now} WHERE id = ${selected.id}::uuid AND removed_at IS NULL`;
    await tx.$executeRaw`
      UPDATE timed_appointments SET
      owner_reminders_revision = CASE WHEN owner_reminders_revision = version THEN ${version}::integer ELSE NULL END,
      version = ${version} WHERE id = ${appointment.data}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_acknowledgments (assignment_id, revision, created_at)
      SELECT id, ${version}, ${now} FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${appointment.data}::uuid AND removed_at IS NULL
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_assignment_audit (id, assignment_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${selected.id}::uuid, ${actor.userId}::uuid, 'REMOVE', ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_mutation_receipts (owner_id, request_key, appointment_id, operation, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${requestKey}::uuid, ${appointment.data}::uuid, 'REMOVE_ASSIGNMENT', ${digest}, ${version})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${appointment.data}::uuid, ${actor.userId}::uuid, ${actor.userId}::uuid, 'REMOVE_ASSIGNMENT', ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'REMOVE_ASSIGNMENT', ${now}, to_jsonb(a)
      FROM timed_appointments a WHERE id = ${appointment.data}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    return { status: "removed", version };
  });
}
