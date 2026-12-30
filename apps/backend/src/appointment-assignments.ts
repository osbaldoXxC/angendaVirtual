import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const assignmentInput = z.strictObject({
  requestKey: id,
  baseVersion: z.number().int().positive().max(2147483646),
  assigneeId: id,
});
type Result =
  | { status: "assigned" | "replayed"; version: number }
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

/** Assign a current eligible account as original owner; assistants cannot mutate directly. */
export async function assignAppointment(
  prisma: PrismaClient,
  accessToken: unknown,
  appointmentId: string,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const target = id.safeParse(appointmentId),
    parsed = assignmentInput.safeParse(body);
  if (!target.success || !parsed.success) return { status: "invalid" };
  const { assigneeId, requestKey, baseVersion } = parsed.data;
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        appointmentId: target.data,
        operation: "ASSIGN",
        ...parsed.data,
      }),
    )
    .digest("hex");
  return mutateCollaboration<Result>(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!calendar) return { status: "not-found" };
    const links = await tx.$queryRaw<
      Array<{ assistant_id: string; status: string; revision: number }>
    >`
      SELECT l.assistant_id, l.status::text AS status, l.revision FROM owner_assistant_links l
      WHERE l.owner_id = ${actor.userId}::uuid AND (
        l.assistant_id = ${assigneeId}::uuid OR l.assistant_id IN (
          SELECT assignee_id FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
            AND appointment_id = ${target.data}::uuid AND removed_at IS NULL
        )
      ) ORDER BY l.assistant_id FOR UPDATE OF l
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
      WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${assigneeId}::uuid) FOR UPDATE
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
      return prior.operation === "ASSIGN" && prior.payload_digest === digest
        ? { status: "replayed", version: prior.result_version }
        : { status: "idempotency-conflict" };
    }
    const assignments = await tx.$queryRaw<
      Array<{
        assignee_id: string;
        link_revision: number | null;
        completed_at: Date | null;
      }>
    >`
      SELECT assignee_id, link_revision, completed_at FROM appointment_assignments
      WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${target.data}::uuid AND removed_at IS NULL
      ORDER BY id FOR UPDATE
    `;
    await tx.$queryRaw`
      SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
        AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL ORDER BY o.id FOR UPDATE OF o
    `;
    await tx.$queryRaw`
      SELECT id FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${target.data}::uuid
        AND processed_at IS NULL AND cancelled_at IS NULL ORDER BY id FOR UPDATE
    `;
    const [credential] = await tx.$queryRaw<Array<{ verified_at: Date }>>`
      SELECT verified_at FROM user_credentials WHERE user_id = ${assigneeId}::uuid FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    const now = clock();
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (appointment.version !== baseVersion)
      return { status: "version-conflict" };
    if (!credential || credential.verified_at > now)
      return { status: "not-found" };
    if (
      appointment.deleted_at ||
      appointment.cancelled_at ||
      appointment.completed_at ||
      appointment.starts_at <= now ||
      assignments.some((a) => a.completed_at !== null)
    )
      return { status: "unavailable" };
    if (assignments.some((a) => a.assignee_id === assigneeId))
      return { status: "state-conflict" };
    const targetLink = links.find((l) => l.assistant_id === assigneeId);
    if (
      assigneeId !== actor.userId &&
      (appointment.visibility !== "SHARED" ||
        !targetLink ||
        targetLink.status !== "ACTIVE")
    )
      return { status: "not-found" };
    for (const assignment of assignments) {
      if (assignment.assignee_id === actor.userId) continue;
      const link = links.find((l) => l.assistant_id === assignment.assignee_id);
      if (
        !link ||
        link.status !== "ACTIVE" ||
        link.revision !== assignment.link_revision
      )
        return { status: "unavailable" };
    }
    // Existing recipients retain their confirmed reminders when another
    // responsible person is added. Do not transfer an uncertain delivery.
    const [uncertain] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT r.id FROM scheduled_reminders r LEFT JOIN reminder_outbox o ON o.reminder_id = r.id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
        AND r.revision = ${baseVersion} AND r.cancelled_at IS NULL AND r.processed_at IS NULL
        AND (o.id IS NULL OR o.dispatched_at IS NOT NULL OR o.cancelled_at IS NOT NULL OR o.delivery_attempted_at IS NOT NULL)
      LIMIT 1
    `;
    if (uncertain) return { status: "unavailable" };
    const assignmentId = randomUUID(),
      version = baseVersion + 1;
    await tx.$executeRaw`
      UPDATE reminder_outbox o SET reservation_digest = NULL, reservation_session_id = NULL, reserved_at = NULL, reserved_until = NULL
      FROM scheduled_reminders r WHERE o.reminder_id = r.id AND r.owner_id = ${actor.userId}::uuid
        AND r.appointment_id = ${target.data}::uuid AND r.revision = ${baseVersion}
        AND r.processed_at IS NULL AND r.cancelled_at IS NULL AND o.dispatched_at IS NULL
        AND o.cancelled_at IS NULL AND o.delivery_attempted_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE scheduled_reminders SET revision = ${version}
      WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${target.data}::uuid
        AND revision = ${baseVersion} AND processed_at IS NULL AND cancelled_at IS NULL
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_assignments (id, appointment_id, owner_id, assignee_id, link_revision, created_at)
      VALUES (${assignmentId}::uuid, ${target.data}::uuid, ${actor.userId}::uuid, ${assigneeId}::uuid,
        ${assigneeId === actor.userId ? null : (targetLink?.revision ?? null)}, ${now})
    `;
    // Adding a responsible person does not itself confirm or schedule their
    // reminders. The owner must make a separate, explicit decision.
    await tx.$executeRaw`
      INSERT INTO assignment_reminder_confirmations (assignment_id, owner_id, appointment_id, created_at)
      VALUES (${assignmentId}::uuid, ${actor.userId}::uuid, ${target.data}::uuid, ${now})
    `;
    const events = [
      {
        recipient: actor.userId,
        kind: "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED",
      },
      ...(assigneeId === actor.userId
        ? []
        : [{ recipient: assigneeId, kind: "ASSIGNMENT_CREATED" }]),
    ];
    for (const event of events) {
      const notificationId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO internal_notifications (id, recipient_id, assignment_id, kind, created_at)
        VALUES (${notificationId}::uuid, ${event.recipient}::uuid, ${assignmentId}::uuid, ${event.kind}, ${now})
      `;
      await tx.$executeRaw`INSERT INTO internal_notification_outbox (notification_id, created_at) VALUES (${notificationId}::uuid, ${now})`;
    }
    await tx.$executeRaw`
      UPDATE timed_appointments SET
      owner_reminders_revision = CASE WHEN owner_reminders_revision = version THEN ${version}::integer ELSE NULL END,
      version = ${version} WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_acknowledgments (assignment_id, revision, created_at)
      SELECT id, ${version}, ${now} FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${target.data}::uuid AND removed_at IS NULL
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_assignment_audit (id, assignment_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${assignmentId}::uuid, ${actor.userId}::uuid, 'ASSIGN', ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_mutation_receipts (owner_id, request_key, appointment_id, operation, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${requestKey}::uuid, ${target.data}::uuid, 'ASSIGN', ${digest}, ${version})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${target.data}::uuid, ${actor.userId}::uuid, ${actor.userId}::uuid, 'ASSIGN', ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'ASSIGN', ${now}, to_jsonb(a)
      FROM timed_appointments a WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    return { status: "assigned", version };
  });
}
