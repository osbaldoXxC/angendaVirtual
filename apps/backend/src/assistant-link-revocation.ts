import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { authenticateAccessToken } from "./session-tokens.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Result = {
  status:
    | "revoked"
    | "already-revoked"
    | "unauthorized"
    | "not-found"
    | "unavailable"
    | "invalid";
};

/** Containment is available without RPO admission. Terminal cases fail closed. */
export async function revokeAssistantLink(
  prisma: PrismaClient,
  accessToken: unknown,
  assistantId: unknown,
  clock: () => Date,
): Promise<Result> {
  if (typeof assistantId !== "string" || !UUID.test(assistantId))
    return { status: "invalid" };
  const assistant = assistantId.toLowerCase();
  return prisma.$transaction(async (tx): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!calendar) return { status: "not-found" };
    const [link] = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      SELECT id, status::text AS status FROM owner_assistant_links
      WHERE owner_id = ${actor.userId}::uuid AND assistant_id = ${assistant}::uuid FOR UPDATE
    `;
    if (!link) return { status: "not-found" };
    if (link.status !== "ACTIVE") {
      const current = await authenticateAccessToken(tx, accessToken, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" };
      const [evidence] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM assistant_link_audit WHERE link_id = ${link.id}::uuid AND operation = 'REVOKE' LIMIT 1
      `;
      return { status: evidence ? "already-revoked" : "unavailable" };
    }
    const appointments = await tx.$queryRaw<
      Array<{
        id: string;
        starts_at: Date;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT a.id, a.starts_at, a.deleted_at, a.cancelled_at, a.completed_at FROM timed_appointments a
      WHERE a.owner_id = ${actor.userId}::uuid AND EXISTS (
        SELECT 1 FROM appointment_assignments x WHERE x.appointment_id = a.id
          AND x.owner_id = a.owner_id AND x.assignee_id = ${assistant}::uuid AND x.removed_at IS NULL
      ) ORDER BY a.id FOR UPDATE OF a
    `;
    const assignments = await tx.$queryRaw<
      Array<{
        id: string;
        appointment_id: string;
        assignee_id: string;
        completed_at: Date | null;
      }>
    >`
      SELECT x.id, x.appointment_id, x.assignee_id, x.completed_at FROM appointment_assignments x
      WHERE x.owner_id = ${actor.userId}::uuid AND x.removed_at IS NULL
        AND x.appointment_id IN (
          SELECT a.id FROM timed_appointments a WHERE a.owner_id = ${actor.userId}::uuid AND EXISTS (
            SELECT 1 FROM appointment_assignments t WHERE t.appointment_id = a.id AND t.owner_id = a.owner_id
              AND t.assignee_id = ${assistant}::uuid AND t.removed_at IS NULL
          )
        ) AND x.assignee_id IN (${actor.userId}::uuid, ${assistant}::uuid)
      ORDER BY x.appointment_id, x.id FOR UPDATE OF x
    `;
    await tx.$queryRaw`
      SELECT id FROM appointment_change_requests WHERE owner_id = ${actor.userId}::uuid
        AND requester_id = ${assistant}::uuid AND status = 'PENDING' ORDER BY id FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    const now = clock();
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    // Past, cancelled, deleted and completed appointments remain historical.
    // They must not prevent revoking current access or be reassigned as new work.
    const activeIds = new Set(
      appointments
        .filter(
          (a) =>
            !a.deleted_at &&
            !a.cancelled_at &&
            !a.completed_at &&
            a.starts_at > now,
        )
        .map((a) => a.id),
    );
    // The treatment of a completed assignment on a still-active appointment
    // remains unresolved; preserve the existing fail-closed rule for that case.
    if (
      assignments.some(
        (a) => activeIds.has(a.appointment_id) && a.completed_at !== null,
      )
    )
      return { status: "unavailable" };

    // Cancel pending work for this owner/recipient, including reminders on
    // appointments without an assignment. Never affect another owner or a
    // completed dispatch; future dispatchers must lock/revalidate this link.
    await tx.$executeRaw`
      UPDATE reminder_outbox o SET cancelled_at = ${now}
      FROM scheduled_reminders r
      WHERE o.reminder_id = r.id AND r.owner_id = ${actor.userId}::uuid
        AND r.recipient_id = ${assistant}::uuid AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE scheduled_reminders SET cancelled_at = ${now}
      WHERE owner_id = ${actor.userId}::uuid AND recipient_id = ${assistant}::uuid
        AND processed_at IS NULL AND cancelled_at IS NULL
    `;

    for (const assignment of assignments) {
      if (
        assignment.assignee_id !== assistant ||
        !activeIds.has(assignment.appointment_id)
      )
        continue;
      await tx.$executeRaw`UPDATE appointment_assignments SET removed_at = ${now} WHERE id = ${assignment.id}::uuid`;
      await tx.$executeRaw`
        INSERT INTO appointment_assignment_audit (id, assignment_id, actor_id, operation, occurred_at)
        VALUES (${randomUUID()}::uuid, ${assignment.id}::uuid, ${actor.userId}::uuid, 'REMOVE_ON_LINK_REVOCATION', ${now})
      `;
      if (
        !assignments.some(
          (a) =>
            a.appointment_id === assignment.appointment_id &&
            a.assignee_id === actor.userId,
        )
      ) {
        const ownerAssignment = randomUUID();
        await tx.$executeRaw`
          INSERT INTO appointment_assignments (id, appointment_id, owner_id, assignee_id, created_at)
          VALUES (${ownerAssignment}::uuid, ${assignment.appointment_id}::uuid, ${actor.userId}::uuid, ${actor.userId}::uuid, ${now})
        `;
        // A newly returned assignment must be acknowledgeable for the current
        // appointment revision; its acknowledgment starts pending.
        await tx.$executeRaw`
          INSERT INTO appointment_acknowledgments (assignment_id, revision, created_at)
          SELECT ${ownerAssignment}::uuid, version, ${now} FROM timed_appointments
          WHERE id = ${assignment.appointment_id}::uuid AND owner_id = ${actor.userId}::uuid
        `;
        await tx.$executeRaw`
          INSERT INTO appointment_assignment_audit (id, assignment_id, actor_id, operation, occurred_at)
          VALUES (${randomUUID()}::uuid, ${ownerAssignment}::uuid, ${actor.userId}::uuid, 'RETURN_TO_OWNER', ${now})
        `;
      }
    }
    const cancelled = await tx.$queryRaw<Array<{ id: string }>>`
      UPDATE appointment_change_requests SET status = 'CANCELLED_LINK_REVOKED', resolved_at = ${now}, resolved_by = ${actor.userId}::uuid
      WHERE owner_id = ${actor.userId}::uuid AND requester_id = ${assistant}::uuid AND status = 'PENDING' AND expires_at > ${now} RETURNING id
    `;
    for (const request of cancelled)
      await tx.$executeRaw`
      INSERT INTO appointment_change_request_audit (id, request_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${request.id}::uuid, ${actor.userId}::uuid, 'CANCEL_LINK_REVOKED', ${now})
    `;
    await tx.$executeRaw`
      UPDATE owner_assistant_links SET status = 'REVOKED', revision = revision + 1
      WHERE id = ${link.id}::uuid AND status = 'ACTIVE'
    `;
    await tx.$executeRaw`
      INSERT INTO assistant_link_audit (id, link_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${link.id}::uuid, ${actor.userId}::uuid, 'REVOKE', ${now})
    `;
    return { status: "revoked" };
  });
}
