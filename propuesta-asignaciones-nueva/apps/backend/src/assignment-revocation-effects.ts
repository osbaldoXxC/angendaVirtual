import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { collaborationEffects } from "./collaboration-effects.js";

const projection = { id: true, calendarId: true, title: true, reason: true, location: true,
  personName: true, caseReference: true, address: true, timeKind: true, civilDate: true,
  civilEndExclusive: true, timeZone: true, startsAt: true, endsAt: true, allDayBusy: true,
  visibility: true, priority: true, modality: true, customModalityId: true, customModalityName: true,
  revision: true, cancelledAt: true, deletedAt: true, completedAt: true, completedById: true } as const;

type Scope = { ownerId: string; assistantId: string; calendarId: string; linkId: string; linkRevision: number; occurredAt: Date };

/** Must run in the revocation transaction after locking the calendar and link.
 * Caller must ensure recoverable RPO protection for these business effects and
 * separately provide durable security containment if RPO is unavailable. */
export async function returnPendingAssignments(tx: Prisma.TransactionClient, scope: Scope) {
  const assignments = await tx.$queryRaw<Array<{ id: string; event_id: string; completed_at: Date | null }>>`
    SELECT id, event_id, completed_at FROM event_assignments
    WHERE calendar_id = ${scope.calendarId}::uuid AND assignee_id = ${scope.assistantId}::uuid
      AND removed_at IS NULL ORDER BY event_id, id`;
  for (const assignment of assignments) {
    await tx.$queryRaw`SELECT id FROM events WHERE id = ${assignment.event_id}::uuid AND calendar_id = ${scope.calendarId}::uuid FOR UPDATE`;
    const previous = await tx.event.findFirst({ where: { id: assignment.event_id, calendarId: scope.calendarId }, select: projection });
    if (!previous) throw new Error("Assignment event unavailable");
    const pendingReturn = !assignment.completed_at && !previous.deletedAt && !previous.cancelledAt && !previous.completedAt;
    const categories = pendingReturn ? await tx.eventCategory.findMany({ where: { eventId: previous.id },
      select: { categoryId: true, nameAtRevision: true, catalogRevisionAtRevision: true }, orderBy: { categoryId: "asc" } }) : [];
    await collaborationEffects.cancelAssignmentReminders(tx, { assignmentId: assignment.id, occurredAt: scope.occurredAt });
    const removed = await tx.$executeRaw`UPDATE event_assignments SET removed_at = ${scope.occurredAt}
      WHERE id = ${assignment.id}::uuid AND removed_at IS NULL`;
    if (removed !== 1) throw new Error("Assignment changed");
    if (!pendingReturn) continue;
    const [ownerAssignment] = await tx.$queryRaw<Array<{ id: string; completed_at: Date | null }>>`
      SELECT id, completed_at FROM event_assignments WHERE event_id = ${previous.id}::uuid
        AND assignee_id = ${scope.ownerId}::uuid AND removed_at IS NULL FOR UPDATE`;
    if (ownerAssignment?.completed_at) {
      await collaborationEffects.cancelAssignmentReminders(tx, { assignmentId: ownerAssignment.id, occurredAt: scope.occurredAt });
      await tx.$executeRaw`UPDATE event_assignments SET removed_at = ${scope.occurredAt} WHERE id = ${ownerAssignment.id}::uuid AND removed_at IS NULL`;
    }
    let ownerAssignmentId = ownerAssignment && !ownerAssignment.completed_at ? ownerAssignment.id : undefined;
    if (!ownerAssignmentId) {
      ownerAssignmentId = randomUUID();
      await tx.$executeRaw`INSERT INTO event_assignments (id, event_id, calendar_id, assignee_id, assigned_by_id, created_at)
        VALUES (${ownerAssignmentId}::uuid, ${previous.id}::uuid, ${scope.calendarId}::uuid,
          ${scope.ownerId}::uuid, ${scope.ownerId}::uuid, ${scope.occurredAt})`;
      await collaborationEffects.prepare(tx, { assignmentId: ownerAssignmentId, eventId: previous.id,
        calendarId: scope.calendarId, ownerId: scope.ownerId, assigneeId: scope.ownerId, revision: previous.revision + 1 });
    }
    const updated = await tx.event.update({ where: { id: previous.id, calendarId: scope.calendarId, revision: previous.revision },
      data: { revision: { increment: 1 } }, select: { revision: true } });
    await tx.eventRevisionSnapshot.create({ data: { eventId: previous.id, revision: previous.revision, content: {
      ...previous, civilDate: previous.civilDate.toISOString(), civilEndExclusive: previous.civilEndExclusive?.toISOString() ?? null,
      startsAt: previous.startsAt?.toISOString() ?? null, endsAt: previous.endsAt?.toISOString() ?? null,
      deletedAt: null, cancelledAt: null, completedAt: null,
      categoryIds: categories.map((c) => c.categoryId), categoryNames: categories.some((c) => c.nameAtRevision === null || c.catalogRevisionAtRevision === null)
        ? null : categories.map((c) => ({ id: c.categoryId, name: c.nameAtRevision, revision: c.catalogRevisionAtRevision })),
    } } });
    await tx.eventChange.create({ data: { eventId: previous.id, revision: updated.revision, operation: "EDITED",
      actorId: scope.ownerId, occurredAt: scope.occurredAt } });
    await tx.$executeRaw`INSERT INTO assignment_changes (assignment_id, event_id, event_revision, actor_id, occurred_at)
      VALUES (${assignment.id}::uuid, ${previous.id}::uuid, ${updated.revision}, ${scope.ownerId}::uuid, ${scope.occurredAt})`;
  }
}
