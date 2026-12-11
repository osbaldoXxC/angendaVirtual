import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";

/** All methods are transaction participants. Call only after locking calendar,
 * current link and event in that order; errors must escape the transaction. */
export const collaborationEffects = {
  async prepare(tx: Prisma.TransactionClient, scope: {
    calendarId: string; eventId: string; ownerId: string; assigneeId: string; assignmentId: string; revision: number;
  }) {
    // No default schedule, delivery or implicit consent. A separately authorized
    // owner action must confirm the recipient before any reminder is scheduled.
    await tx.$executeRaw`INSERT INTO reminder_recipients
      (assignment_id, event_id, calendar_id, recipient_id, status, created_at, changed_at)
      VALUES (${scope.assignmentId}::uuid, ${scope.eventId}::uuid, ${scope.calendarId}::uuid,
        ${scope.assigneeId}::uuid, 'AWAITING_CONFIRMATION', now(), now())`;
  },
  async cancelLinkRequests(tx: Prisma.TransactionClient, scope: {
    calendarId: string; linkId: string; linkRevision: number; occurredAt: Date;
  }) {
    await tx.$executeRaw`UPDATE event_change_requests SET status = CASE WHEN expires_at <= ${scope.occurredAt} THEN 'EXPIRED' ELSE 'CANCELLED' END,
      resolved_at = ${scope.occurredAt}, resolution_reason = CASE WHEN expires_at <= ${scope.occurredAt} THEN 'EXPIRED' ELSE 'LINK_REVOKED' END
      WHERE calendar_id = ${scope.calendarId}::uuid AND link_id = ${scope.linkId}::uuid
        AND link_revision = ${scope.linkRevision} AND status = 'PENDING'`;
  },
  async cancelEventRequests(tx: Prisma.TransactionClient, scope: {
    calendarId: string; eventId: string; occurredAt: Date;
  }) {
    const affected = await tx.$queryRaw<Array<{ requester_id: string; resolution_reason: string }>>`
      UPDATE event_change_requests SET status = CASE WHEN expires_at <= ${scope.occurredAt} THEN 'EXPIRED' ELSE 'CANCELLED' END, resolved_at = ${scope.occurredAt},
        resolution_reason = CASE WHEN expires_at <= ${scope.occurredAt} THEN 'EXPIRED' ELSE 'EVENT_PRIVATE' END
      WHERE calendar_id = ${scope.calendarId}::uuid AND event_id = ${scope.eventId}::uuid
        AND status = 'PENDING' RETURNING requester_id, resolution_reason`;
    // Only a neutral type is persisted. No event content or title is pushed.
    for (const recipient of new Set(affected.filter((row) => row.resolution_reason === "EVENT_PRIVATE").map((row) => row.requester_id))) {
      await tx.$executeRaw`INSERT INTO collaboration_notices (id, recipient_id, event_id, kind, created_at)
        VALUES (${randomUUID()}::uuid, ${recipient}::uuid, ${scope.eventId}::uuid, 'ACCESS_CHANGED', ${scope.occurredAt})`;
    }
  },
  async cancelAssignmentReminders(tx: Prisma.TransactionClient, scope: { assignmentId: string; occurredAt: Date }) {
    await tx.$executeRaw`UPDATE scheduled_reminders SET status = 'CANCELLED', changed_at = ${scope.occurredAt}
      WHERE assignment_id = ${scope.assignmentId}::uuid AND status = 'PENDING'`;
    await tx.$executeRaw`UPDATE reminder_recipients SET status = 'CANCELLED', changed_at = ${scope.occurredAt}
      WHERE assignment_id = ${scope.assignmentId}::uuid AND status <> 'CANCELLED'`;
  },
};
