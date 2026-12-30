import { teamAlias } from "./team-directory.js";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { runAgendaMutation } from "./calendar-repository.js";
import { lockViewers, viewerSelection } from "./appointment-viewers.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const bodySchema = z.strictObject({
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
  impactToken: z.string().regex(/^[a-f0-9]{64}$/),
});
type Assignment = {
  id: string;
  assignee_id: string;
  link_revision: number | null;
  completed_at: Date | null;
};
type Appointment = {
  viewer_links: Record<string, number> | null;
  version: number;
  visibility: string;
  visibility_epoch: number;
  starts_at: Date;
  deleted_at: Date | null;
  cancelled_at: Date | null;
  completed_at: Date | null;
};

function impact(
  ownerId: string,
  appointmentId: string,
  row: Appointment,
  assignments: Assignment[],
  pending: { id: string }[],
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        ownerId,
        appointmentId,
        version: row.version,
        visibilityEpoch: row.visibility_epoch,
        pending: pending.map((request) => request.id),
        assistants: assignments
          .filter((a) => a.assignee_id !== ownerId)
          .map((a) => [a.id, a.assignee_id, a.link_revision])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      }),
    )
    .digest("hex");
}

async function lockRows(
  tx: Prisma.TransactionClient,
  ownerId: string,
  appointmentId: string,
) {
  const [calendar] = await tx.$queryRaw<
    Array<{ id: string }>
  >`SELECT id FROM calendars WHERE owner_id = ${ownerId}::uuid FOR UPDATE`;
  if (!calendar) return null;
  const links = await tx.$queryRaw<
    Array<{
      assistant_id: string;
      status: string;
      revision: number;
      username: string | null;
    }>
  >`
    SELECT l.assistant_id, l.status::text AS status, l.revision,p.username FROM owner_assistant_links l
    LEFT JOIN user_profiles p ON p.user_id=l.assistant_id AND l.status='ACTIVE'
    WHERE l.owner_id = ${ownerId}::uuid AND l.assistant_id IN (
      SELECT assignee_id FROM appointment_assignments WHERE owner_id = ${ownerId}::uuid
        AND appointment_id = ${appointmentId}::uuid AND removed_at IS NULL
    ) ORDER BY l.assistant_id FOR UPDATE OF l
  `;
  const [row] = await tx.$queryRaw<Appointment[]>`
    SELECT version, visibility, visibility_epoch, starts_at, deleted_at, cancelled_at, completed_at, viewer_links
    FROM timed_appointments WHERE id = ${appointmentId}::uuid AND owner_id = ${ownerId}::uuid FOR UPDATE
  `;
  if (!row) return null;
  const assignments = await tx.$queryRaw<Assignment[]>`
    SELECT id, assignee_id, link_revision, completed_at FROM appointment_assignments
    WHERE owner_id = ${ownerId}::uuid AND appointment_id = ${appointmentId}::uuid AND removed_at IS NULL ORDER BY id FOR UPDATE
  `;
  const pending = await tx.$queryRaw<Array<{ id: string; expires_at: Date }>>`
    SELECT id, expires_at FROM appointment_change_requests WHERE owner_id = ${ownerId}::uuid
      AND appointment_id = ${appointmentId}::uuid AND status = 'PENDING' ORDER BY id FOR UPDATE
  `;
  return { row, assignments, links, pending };
}

/** Authorized preview does not change state and does not require the RPO write gate. */
export async function previewPrivatization(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  clock: () => Date,
) {
  const target = uuid.safeParse(appointmentId);
  if (!target.success) return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const data = await lockRows(tx, actor.userId, target.data);
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    if (!data || data.row.deleted_at) return { status: "not-found" as const };
    if (data.row.visibility !== "SHARED")
      return { status: "state-conflict" as const };
    return {
      status: "ok" as const,
      version: data.row.version,
      viewerLinks: data.row.viewer_links,
      removedAssignments: data.assignments
        .filter((a) => a.assignee_id !== actor.userId)
        .map((a) => ({
          id: a.id,
          assigneeId: a.assignee_id,
          alias: teamAlias(
            actor.userId,
            a.assignee_id,
            data.links.find(
              (link) =>
                link.assistant_id === a.assignee_id &&
                link.revision === a.link_revision,
            )?.username,
          ),
        })),
      impactToken: impact(
        actor.userId,
        target.data,
        data.row,
        data.assignments,
        data.pending,
      ),
    };
  });
}

/** Explicit owner confirmation privatizes without modifying links or deleting history. */
export async function privatizeAppointment(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  body: unknown,
  clock: () => Date,
) {
  const target = uuid.safeParse(appointmentId),
    parsed = bodySchema.safeParse(body);
  if (!target.success || !parsed.success) return { status: "invalid" as const };
  const { requestKey, baseVersion, impactToken } = parsed.data;
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        appointmentId: target.data,
        operation: "PRIVATIZE",
        ...parsed.data,
      }),
    )
    .digest("hex");
  return runAgendaMutation(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const data = await lockRows(tx, actor.userId, target.data);
    if (!data) return { status: "not-found" as const };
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
        return { status: "unauthorized" as const };
      return prior.operation === "PRIVATIZE" && prior.payload_digest === digest
        ? { status: "replayed" as const, version: prior.result_version }
        : { status: "idempotency-conflict" as const };
    }
    const pending = data.pending;
    await tx.$queryRaw`
      SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
        AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL ORDER BY o.id FOR UPDATE OF o
    `;
    await tx.$queryRaw`
      SELECT id FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${target.data}::uuid
        AND processed_at IS NULL AND cancelled_at IS NULL ORDER BY id FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, token, clock);
    let now = clock();
    const row = data.row;
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    if (row.version !== baseVersion)
      return { status: "version-conflict" as const };
    if (
      row.deleted_at ||
      row.cancelled_at ||
      row.completed_at ||
      row.starts_at <= now ||
      data.assignments.some((a) => a.completed_at !== null)
    )
      return { status: "unavailable" as const };
    if (row.visibility !== "SHARED")
      return { status: "state-conflict" as const };
    if (
      impact(actor.userId, target.data, row, data.assignments, pending) !==
      impactToken
    )
      return { status: "impact-changed" as const };
    for (const assignment of data.assignments) {
      if (assignment.assignee_id === actor.userId) continue;
      const link = data.links.find(
        (l) => l.assistant_id === assignment.assignee_id,
      );
      if (
        !link ||
        link.status !== "ACTIVE" ||
        link.revision !== assignment.link_revision
      )
        return { status: "unavailable" as const };
    }
    const [uncertain] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT r.id FROM scheduled_reminders r LEFT JOIN reminder_outbox o ON o.reminder_id = r.id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
        AND r.revision = ${baseVersion} AND r.cancelled_at IS NULL AND r.processed_at IS NULL
        AND ((o.delivery_attempted_at IS NOT NULL AND o.dispatched_at IS NULL) OR
          (r.recipient_id = ${actor.userId}::uuid AND (o.id IS NULL OR o.dispatched_at IS NOT NULL OR o.cancelled_at IS NOT NULL))) LIMIT 1
    `;
    if (uncertain) return { status: "unavailable" as const };
    const finalActor = await authenticateAccessToken(tx, token, clock);
    now = clock();
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    if (row.starts_at <= now) return { status: "unavailable" as const };
    const version = baseVersion + 1;
    await tx.$executeRaw`
      UPDATE reminder_outbox o SET cancelled_at = ${now} FROM scheduled_reminders r
      WHERE o.reminder_id = r.id AND r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
        AND r.recipient_id <> ${actor.userId}::uuid AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE scheduled_reminders SET cancelled_at = ${now} WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${target.data}::uuid AND recipient_id <> ${actor.userId}::uuid AND processed_at IS NULL AND cancelled_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE reminder_outbox o SET reservation_digest = NULL, reservation_session_id = NULL, reserved_at = NULL, reserved_until = NULL
      FROM scheduled_reminders r WHERE o.reminder_id = r.id AND r.owner_id = ${actor.userId}::uuid
        AND r.appointment_id = ${target.data}::uuid AND r.recipient_id = ${actor.userId}::uuid AND r.revision = ${baseVersion}
        AND r.processed_at IS NULL AND r.cancelled_at IS NULL AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL AND o.delivery_attempted_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE scheduled_reminders SET revision = ${version} WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${target.data}::uuid AND recipient_id = ${actor.userId}::uuid AND revision = ${baseVersion}
        AND processed_at IS NULL AND cancelled_at IS NULL
    `;
    for (const assignment of data.assignments) {
      if (assignment.assignee_id === actor.userId) continue;
      await tx.$executeRaw`UPDATE appointment_assignments SET removed_at = ${now} WHERE id = ${assignment.id}::uuid`;
      await tx.$executeRaw`
        INSERT INTO appointment_assignment_audit (id, assignment_id, actor_id, operation, occurred_at)
        VALUES (${randomUUID()}::uuid, ${assignment.id}::uuid, ${actor.userId}::uuid, 'REMOVE_ON_PRIVATIZATION', ${now})
      `;
    }
    await tx.$executeRaw`
      WITH cancelled AS (
        UPDATE appointment_change_requests SET status = 'CANCELLED_PRIVACY',
          resolved_at = ${now}, resolved_by = ${actor.userId}::uuid
        WHERE appointment_id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid
          AND status = 'PENDING' AND expires_at > ${now}
        RETURNING id
      )
      INSERT INTO appointment_change_request_audit(id, request_id, actor_id, operation, occurred_at)
      SELECT gen_random_uuid(), id, ${actor.userId}::uuid, 'CANCEL_PRIVACY', ${now} FROM cancelled
    `;
    await tx.$executeRaw`UPDATE timed_appointments SET visibility = 'PRIVATE', viewer_links = NULL,
      owner_reminders_revision = CASE WHEN owner_reminders_revision = version THEN ${version}::integer ELSE NULL END,
      version = ${version} WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`
      INSERT INTO appointment_acknowledgments (assignment_id, revision, created_at)
      SELECT id, ${version}, ${now} FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${target.data}::uuid AND removed_at IS NULL
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_mutation_receipts (owner_id, request_key, appointment_id, operation, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${requestKey}::uuid, ${target.data}::uuid, 'PRIVATIZE', ${digest}, ${version})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${target.data}::uuid, ${actor.userId}::uuid, ${actor.userId}::uuid, 'PRIVATIZE', ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'PRIVATIZE', ${now}, to_jsonb(a)
      FROM timed_appointments a WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    return { status: "applied" as const, version };
  });
}

const shareBody = z.strictObject({
  viewers: viewerSelection.optional(),
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
});

/** Sharing is a separate owner action; no assignments, reminders, or historic audiences are restored. */
export async function shareAppointment(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  body: unknown,
  clock: () => Date,
) {
  const target = uuid.safeParse(appointmentId),
    parsed = shareBody.safeParse(body);
  if (!target.success || !parsed.success) return { status: "invalid" as const };
  const { requestKey, baseVersion } = parsed.data;
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        appointmentId: target.data,
        operation: "SHARE",
        ...parsed.data,
      }),
    )
    .digest("hex");
  return runAgendaMutation(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const data = await lockRows(tx, actor.userId, target.data);
    if (!data) return { status: "not-found" as const };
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
        return { status: "unauthorized" as const };
      return prior.operation === "SHARE" && prior.payload_digest === digest
        ? { status: "replayed" as const, version: prior.result_version }
        : { status: "idempotency-conflict" as const };
    }
    const viewers = await lockViewers(tx, actor.userId, parsed.data.viewers);
    if (viewers === false) return { status: "state-conflict" as const };
    const pending = data.pending;
    await tx.$queryRaw`
      SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id=o.reminder_id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
        AND r.processed_at IS NULL AND r.cancelled_at IS NULL ORDER BY o.id FOR UPDATE OF o`;
    const reminders = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT r.id FROM scheduled_reminders r LEFT JOIN reminder_outbox o ON o.reminder_id=r.id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${target.data}::uuid
        AND r.processed_at IS NULL AND r.cancelled_at IS NULL
        AND (r.recipient_id <> ${actor.userId}::uuid OR r.revision <> ${baseVersion}
          OR o.id IS NULL OR o.cancelled_at IS NOT NULL OR o.dispatched_at IS NOT NULL OR o.delivery_attempted_at IS NOT NULL)
      ORDER BY r.id FOR UPDATE OF r`;
    const current = await authenticateAccessToken(tx, token, clock);
    const now = clock();
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const row = data.row;
    if (row.version !== baseVersion)
      return { status: "version-conflict" as const };
    if (row.visibility !== "PRIVATE")
      return { status: "state-conflict" as const };
    if (
      row.deleted_at ||
      row.cancelled_at ||
      row.completed_at ||
      row.starts_at <= now ||
      pending.some((request) => request.expires_at > now) ||
      reminders.length ||
      data.assignments.some(
        (a) => a.completed_at !== null || a.assignee_id !== actor.userId,
      )
    )
      return { status: "unavailable" as const };
    const version = baseVersion + 1;
    await tx.$executeRaw`UPDATE reminder_outbox o SET reservation_digest = NULL, reservation_session_id = NULL, reserved_at = NULL, reserved_until = NULL
      FROM scheduled_reminders r WHERE o.reminder_id=r.id AND r.owner_id=${actor.userId}::uuid
        AND r.appointment_id=${target.data}::uuid AND r.recipient_id=r.owner_id AND r.revision=${baseVersion}
        AND r.processed_at IS NULL AND r.cancelled_at IS NULL AND o.delivery_attempted_at IS NULL AND o.dispatched_at IS NULL`;
    await tx.$executeRaw`UPDATE scheduled_reminders SET revision=${version} WHERE owner_id=${actor.userId}::uuid
      AND appointment_id=${target.data}::uuid AND recipient_id=owner_id AND revision=${baseVersion}
      AND processed_at IS NULL AND cancelled_at IS NULL`;
    await tx.$executeRaw`UPDATE timed_appointments SET visibility = 'SHARED', viewer_links = ${viewers}::jsonb,
      owner_reminders_revision = CASE WHEN owner_reminders_revision = version THEN ${version}::integer ELSE NULL END,
      version = ${version} WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`
      INSERT INTO appointment_acknowledgments (assignment_id, revision, created_at)
      SELECT id, ${version}, ${now} FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${target.data}::uuid AND removed_at IS NULL
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_mutation_receipts (owner_id, request_key, appointment_id, operation, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${requestKey}::uuid, ${target.data}::uuid, 'SHARE', ${digest}, ${version})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${target.data}::uuid, ${actor.userId}::uuid, ${actor.userId}::uuid, 'SHARE', ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'SHARE', ${now}, to_jsonb(a)
      FROM timed_appointments a WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    return { status: "applied" as const, version };
  });
}
