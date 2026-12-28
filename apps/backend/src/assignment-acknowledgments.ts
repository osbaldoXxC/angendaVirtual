import { teamAlias } from "./team-directory.js";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";

const uuid = z.uuid().transform((v) => v.toLowerCase());
const initialCursor = "00000000-0000-0000-0000-000000000000";
const pageSize = 50;
const ackInput = z.strictObject({
  revision: z.number().int().positive().max(2147483647),
});

/** The owner sees eligible current assignees; an assistant sees only itself. */
export async function listAppointmentAssignments(
  prisma: PrismaClient,
  accessToken: unknown,
  appointmentId: string,
  cursor: string | null,
  clock: () => Date,
) {
  const target = uuid.safeParse(appointmentId);
  const position =
    cursor === null
      ? { success: true as const, data: initialCursor }
      : uuid.safeParse(cursor);
  if (!target.success || !position.success)
    return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [scope] = await tx.$queryRaw<Array<{ owner_id: string }>>`
      SELECT owner_id FROM timed_appointments WHERE id = ${target.data}::uuid
    `;
    if (!scope) return { status: "not-found" as const };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${scope.owner_id}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    if (scope.owner_id !== actor.userId) {
      const [link] = await tx.$queryRaw<
        Array<{ status: string; revision: number }>
      >`
        SELECT status::text AS status, revision FROM owner_assistant_links
        WHERE owner_id = ${scope.owner_id}::uuid AND assistant_id = ${actor.userId}::uuid FOR UPDATE
      `;
      if (!link || link.status !== "ACTIVE")
        return { status: "not-found" as const };
    }
    const [appointment] = await tx.$queryRaw<
      Array<{ version: number; visibility: string; deleted_at: Date | null }>
    >`
      SELECT version, visibility, deleted_at FROM timed_appointments
      WHERE id = ${target.data}::uuid AND owner_id = ${scope.owner_id}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${actor.userId}::uuid) FOR UPDATE
    `;
    if (
      !appointment ||
      appointment.deleted_at ||
      (scope.owner_id !== actor.userId && appointment.visibility !== "SHARED")
    )
      return { status: "not-found" as const };
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        assignee_id: string;
        username: string | null;
        created_at: Date;
        completed_at: Date | null;
        completed_revision: number | null;
        ack_revision: number | null;
        acknowledged_at: Date | null;
      }>
    >`
      SELECT p.username, x.id, x.assignee_id, x.created_at, x.completed_at, x.completed_revision, k.revision AS ack_revision, k.acknowledged_at
      FROM appointment_assignments x
      LEFT JOIN user_profiles p ON p.user_id=x.assignee_id
      LEFT JOIN appointment_acknowledgments k ON k.assignment_id = x.id AND k.revision = ${appointment.version}
      LEFT JOIN owner_assistant_links l ON l.owner_id = x.owner_id AND l.assistant_id = x.assignee_id
      WHERE x.owner_id = ${scope.owner_id}::uuid AND x.appointment_id = ${target.data}::uuid
        AND x.removed_at IS NULL AND x.id > ${position.data}::uuid
        AND (${actor.userId}::uuid = ${scope.owner_id}::uuid OR x.assignee_id = ${actor.userId}::uuid)
        AND (x.assignee_id = x.owner_id OR (l.status = 'ACTIVE' AND l.revision = x.link_revision))
      ORDER BY x.id LIMIT ${pageSize + 1} FOR SHARE OF x
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const page = rows.slice(0, pageSize);
    return {
      status: "ok" as const,
      revision: appointment.version,
      items: page.map((row) => ({
        id: row.id,
        assigneeId: row.assignee_id,
        alias: teamAlias(scope.owner_id, row.assignee_id, row.username),
        isMine: row.assignee_id === actor.userId,
        createdAt: row.created_at,
        completedAt:
          row.completed_revision === appointment.version
            ? row.completed_at
            : null,
        acknowledgment:
          row.ack_revision === null
            ? "unavailable"
            : row.acknowledged_at
              ? "acknowledged"
              : "pending",
        acknowledgedAt: row.acknowledged_at,
      })),
      nextCursor: rows.length > pageSize ? page[page.length - 1].id : null,
    };
  });
}

/** Idempotent by assignment and revision; acknowledging is not completion. */
export async function acknowledgeOwnAssignment(
  prisma: PrismaClient,
  accessToken: unknown,
  assignmentId: string,
  body: unknown,
  clock: () => Date,
) {
  const target = uuid.safeParse(assignmentId),
    parsed = ackInput.safeParse(body);
  if (!target.success || !parsed.success) return { status: "invalid" as const };
  return mutateCollaboration(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [scope] = await tx.$queryRaw<
      Array<{ owner_id: string; appointment_id: string }>
    >`
      SELECT owner_id, appointment_id FROM appointment_assignments
      WHERE id = ${target.data}::uuid AND assignee_id = ${actor.userId}::uuid
    `;
    if (!scope) return { status: "not-found" as const };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${scope.owner_id}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    let linkRevision: number | null = null;
    if (scope.owner_id !== actor.userId) {
      const [link] = await tx.$queryRaw<
        Array<{ status: string; revision: number }>
      >`
        SELECT status::text AS status, revision FROM owner_assistant_links
        WHERE owner_id = ${scope.owner_id}::uuid AND assistant_id = ${actor.userId}::uuid FOR UPDATE
      `;
      if (!link || link.status !== "ACTIVE")
        return { status: "not-found" as const };
      linkRevision = link.revision;
    }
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
      WHERE id = ${scope.appointment_id}::uuid AND owner_id = ${scope.owner_id}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${actor.userId}::uuid) FOR UPDATE
    `;
    const [assignment] = await tx.$queryRaw<
      Array<{
        removed_at: Date | null;
        completed_at: Date | null;
        link_revision: number | null;
      }>
    >`
      SELECT removed_at, completed_at, link_revision FROM appointment_assignments
      WHERE id = ${target.data}::uuid AND assignee_id = ${actor.userId}::uuid
        AND owner_id = ${scope.owner_id}::uuid AND appointment_id = ${scope.appointment_id}::uuid FOR UPDATE
    `;
    if (
      !appointment ||
      !assignment ||
      assignment.removed_at ||
      (scope.owner_id !== actor.userId &&
        (appointment.visibility !== "SHARED" ||
          assignment.link_revision !== linkRevision))
    )
      return { status: "not-found" as const };
    await admit();
    const [ack] = await tx.$queryRaw<Array<{ acknowledged_at: Date | null }>>`
      SELECT acknowledged_at FROM appointment_acknowledgments
      WHERE assignment_id = ${target.data}::uuid AND revision = ${parsed.data.revision} FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    const now = clock();
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    if (appointment.version !== parsed.data.revision)
      return { status: "version-conflict" as const };
    if (
      appointment.deleted_at ||
      appointment.cancelled_at ||
      appointment.completed_at ||
      assignment.completed_at ||
      appointment.starts_at <= now
    )
      return { status: "unavailable" as const };
    if (!ack) return { status: "unavailable" as const };
    if (ack.acknowledged_at)
      return {
        status: "acknowledged" as const,
        acknowledgedAt: ack.acknowledged_at,
        revision: appointment.version,
      };
    await tx.$executeRaw`
      UPDATE appointment_acknowledgments SET acknowledged_at = ${now}
      WHERE assignment_id = ${target.data}::uuid AND revision = ${appointment.version} AND acknowledged_at IS NULL
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_assignment_audit (id, assignment_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${target.data}::uuid, ${actor.userId}::uuid, 'ACKNOWLEDGE', ${now})
    `;
    if (scope.owner_id !== actor.userId) {
      const notificationId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO internal_notifications (id, recipient_id, assignment_id, appointment_revision, kind, created_at)
        VALUES (${notificationId}::uuid, ${scope.owner_id}::uuid, ${target.data}::uuid, ${appointment.version}, 'ASSIGNMENT_ACKNOWLEDGED', ${now})
      `;
      await tx.$executeRaw`INSERT INTO internal_notification_outbox (notification_id, created_at) VALUES (${notificationId}::uuid, ${now})`;
    }
    const finalActor = await authenticateAccessToken(tx, accessToken, clock),
      finalNow = clock();
    if (
      !finalActor ||
      finalActor.sessionId !== actor.sessionId ||
      !(finalNow instanceof Date) ||
      !Number.isFinite(finalNow.getTime()) ||
      finalNow < now ||
      appointment.starts_at <= finalNow
    )
      throw new Error("Acknowledgment authority expired");
    return {
      status: "acknowledged" as const,
      acknowledgedAt: now,
      revision: appointment.version,
    };
  });
}
