import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const bodySchema = z.strictObject({
  revision: z.number().int().positive(),
  confirmed: z.literal(true),
});
type Result =
  | {
      status: "completed" | "replayed";
      revision: number;
      completedAt: Date;
      appointmentCompleted: boolean;
    }
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "not-found"
        | "unavailable"
        | "version-conflict";
    };

/** A responsible person completes only their own assignment. */
export async function completeOwnAssignment(
  prisma: PrismaClient,
  token: unknown,
  assignmentId: string,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const target = uuid.safeParse(assignmentId),
    parsed = bodySchema.safeParse(body);
  if (!target.success || !parsed.success) return { status: "invalid" };
  return mutateCollaboration(prisma, async (tx, admit): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    const [scope] = await tx.$queryRaw<
      Array<{ owner_id: string; appointment_id: string }>
    >`
      SELECT owner_id, appointment_id FROM appointment_assignments
      WHERE id = ${target.data}::uuid AND assignee_id = ${actor.userId}::uuid
    `;
    if (!scope) return { status: "not-found" };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE owner_id = ${scope.owner_id}::uuid FOR UPDATE
    `;
    if (!calendar) return { status: "not-found" };
    const links = await tx.$queryRaw<
      Array<{ assistant_id: string; status: string; revision: number }>
    >`
      SELECT l.assistant_id, l.status::text AS status, l.revision FROM owner_assistant_links l
      WHERE l.owner_id = ${scope.owner_id}::uuid AND l.assistant_id IN (
        SELECT assignee_id FROM appointment_assignments WHERE owner_id = ${scope.owner_id}::uuid
          AND appointment_id = ${scope.appointment_id}::uuid AND removed_at IS NULL
      ) ORDER BY l.assistant_id FOR UPDATE OF l
    `;
    const [appointment] = await tx.$queryRaw<
      Array<{
        version: number;
        visibility: string;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT version, visibility, deleted_at, cancelled_at, completed_at FROM timed_appointments
      WHERE id = ${scope.appointment_id}::uuid AND owner_id = ${scope.owner_id}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${actor.userId}::uuid) FOR UPDATE
    `;
    if (!appointment) return { status: "not-found" };
    const assignments = await tx.$queryRaw<
      Array<{
        id: string;
        assignee_id: string;
        link_revision: number | null;
        completed_at: Date | null;
        completed_revision: number | null;
        acknowledged_at: Date | null;
      }>
    >`
      SELECT x.id, x.assignee_id, x.link_revision, x.completed_at, x.completed_revision, k.acknowledged_at
      FROM appointment_assignments x LEFT JOIN appointment_acknowledgments k
        ON k.assignment_id = x.id AND k.revision = ${parsed.data.revision}
      WHERE x.owner_id = ${scope.owner_id}::uuid AND x.appointment_id = ${scope.appointment_id}::uuid
        AND x.removed_at IS NULL ORDER BY x.id FOR UPDATE OF x
    `;
    const own = assignments.find(
      (a) => a.id === target.data && a.assignee_id === actor.userId,
    );
    if (
      !own ||
      (scope.owner_id !== actor.userId && appointment.visibility !== "SHARED")
    )
      return { status: "not-found" };
    for (const assignment of assignments) {
      if (assignment.assignee_id !== scope.owner_id) {
        const link = links.find(
          (l) => l.assistant_id === assignment.assignee_id,
        );
        if (
          !link ||
          link.status !== "ACTIVE" ||
          assignment.link_revision !== link.revision
        )
          return {
            status:
              assignment.assignee_id === actor.userId
                ? "not-found"
                : "unavailable",
          };
      }
      if (
        assignment.completed_at &&
        (assignment.completed_revision !== parsed.data.revision ||
          !assignment.acknowledged_at)
      )
        return { status: "unavailable" };
    }
    await admit();
    const finalCompletion =
      assignments.length > 0 &&
      assignments.every((a) => a.id === target.data || a.completed_at !== null);
    let pending: Array<{ id: string; expires_at: Date }> = [];
    if (finalCompletion && !own.completed_at) {
      pending = await tx.$queryRaw<Array<{ id: string; expires_at: Date }>>`
        SELECT id, expires_at FROM appointment_change_requests WHERE owner_id = ${scope.owner_id}::uuid
          AND appointment_id = ${scope.appointment_id}::uuid AND status = 'PENDING' ORDER BY id FOR UPDATE
      `;
    }
    await tx.$queryRaw`
      SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
      WHERE r.owner_id = ${scope.owner_id}::uuid AND r.appointment_id = ${scope.appointment_id}::uuid
        AND (${finalCompletion} OR r.recipient_id = ${actor.userId}::uuid)
        AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL ORDER BY o.id FOR UPDATE OF o
    `;
    await tx.$queryRaw`
      SELECT id FROM scheduled_reminders WHERE owner_id = ${scope.owner_id}::uuid AND appointment_id = ${scope.appointment_id}::uuid
        AND (${finalCompletion} OR recipient_id = ${actor.userId}::uuid)
        AND processed_at IS NULL AND cancelled_at IS NULL ORDER BY id FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, token, clock);
    const now = clock();
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (pending.some((request) => request.expires_at > now))
      return { status: "unavailable" };
    if (appointment.version !== parsed.data.revision)
      return { status: "version-conflict" };
    if (
      appointment.deleted_at ||
      appointment.cancelled_at ||
      !own.acknowledged_at
    )
      return { status: "unavailable" };
    if (own.completed_at) {
      if (own.completed_revision !== appointment.version)
        return { status: "unavailable" };
      return {
        status: "replayed",
        revision: appointment.version,
        completedAt: own.completed_at,
        appointmentCompleted: appointment.completed_at !== null,
      };
    }
    if (appointment.completed_at) return { status: "unavailable" };
    // The affected recipient(s) may already have an unacknowledged delivery.
    // Keep completion pending until the provider outcome is reconciled.
    const [uncertain] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
      WHERE r.owner_id = ${scope.owner_id}::uuid AND r.appointment_id = ${scope.appointment_id}::uuid
        AND (${finalCompletion} OR r.recipient_id = ${actor.userId}::uuid)
        AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL AND o.delivery_attempted_at IS NOT NULL
      LIMIT 1
    `;
    if (uncertain) return { status: "unavailable" };
    await tx.$executeRaw`
      UPDATE appointment_assignments SET completed_at = ${now}, completed_revision = ${appointment.version}
      WHERE id = ${target.data}::uuid AND completed_at IS NULL AND removed_at IS NULL
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_assignment_audit (id, assignment_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${target.data}::uuid, ${actor.userId}::uuid, 'COMPLETE', ${now})
    `;
    if (scope.owner_id !== actor.userId) {
      const notificationId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO internal_notifications (id, recipient_id, assignment_id, appointment_revision, kind, created_at)
        VALUES (${notificationId}::uuid, ${scope.owner_id}::uuid, ${target.data}::uuid, ${appointment.version}, 'ASSIGNMENT_COMPLETED', ${now})
      `;
      await tx.$executeRaw`INSERT INTO internal_notification_outbox (notification_id, created_at) VALUES (${notificationId}::uuid, ${now})`;
    }
    await tx.$executeRaw`
      UPDATE reminder_outbox o SET cancelled_at = ${now} FROM scheduled_reminders r
      WHERE o.reminder_id = r.id AND r.owner_id = ${scope.owner_id}::uuid AND r.appointment_id = ${scope.appointment_id}::uuid
        AND (${finalCompletion} OR r.recipient_id = ${actor.userId}::uuid) AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE scheduled_reminders SET cancelled_at = ${now} WHERE owner_id = ${scope.owner_id}::uuid
        AND appointment_id = ${scope.appointment_id}::uuid AND (${finalCompletion} OR recipient_id = ${actor.userId}::uuid)
        AND processed_at IS NULL AND cancelled_at IS NULL
    `;
    if (finalCompletion) {
      await tx.$executeRaw`
        UPDATE timed_appointments SET completed_at = ${now}, completion_revision = 1
        WHERE id = ${scope.appointment_id}::uuid AND owner_id = ${scope.owner_id}::uuid
      `;
      await tx.$executeRaw`
        INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
        VALUES (${randomUUID()}::uuid, ${scope.appointment_id}::uuid, ${scope.owner_id}::uuid, ${actor.userId}::uuid, 'COMPLETE_COLLECTIVE', ${now})
      `;
    }
    const finalActor = await authenticateAccessToken(tx, token, clock),
      finalNow = clock();
    if (
      !finalActor ||
      finalActor.sessionId !== actor.sessionId ||
      !(finalNow instanceof Date) ||
      !Number.isFinite(finalNow.getTime()) ||
      finalNow < now
    )
      throw new Error("Completion authority expired");
    return {
      status: "completed",
      revision: appointment.version,
      completedAt: now,
      appointmentCompleted: finalCompletion,
    };
  });
}
