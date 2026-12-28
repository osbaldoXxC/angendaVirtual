import { randomUUID } from "node:crypto";
import type { ApprovalMutation } from "./approval-challenges.js";
import { storedChangeRequestPatchSchema } from "./change-request-patch.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

/** Transaction-only mutation for a verified APPROVAL challenge. The caller
 * authenticates the token, consumes the challenge in this same transaction,
 * and rolls back if this returns denied or final revalidation fails. It is
 * not an HTTP handler and does not itself verify an OTP. */
export const applyApprovedTextChange: ApprovalMutation = async (
  tx,
  scope,
  clock,
) => {
  const [session] = await tx.$queryRaw<
    Array<{
      revoked_at: Date | null;
      expires_at: Date;
      access_expires_at: Date;
    }>
  >`
    SELECT revoked_at, expires_at, access_expires_at FROM auth_sessions
    WHERE id = ${scope.sessionId}::uuid AND user_id = ${scope.ownerId}::uuid FOR UPDATE
  `;
  const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM calendars WHERE owner_id = ${scope.ownerId}::uuid FOR UPDATE
  `;
  const [request] = await tx.$queryRaw<
    Array<{
      appointment_id: string;
      requester_id: string;
      link_revision: number;
      base_version: number;
      status: string;
      expires_at: Date;
      patch: unknown;
    }>
  >`
    SELECT appointment_id, requester_id, link_revision, base_version, status, expires_at, patch
    FROM appointment_change_requests WHERE id = ${scope.requestId}::uuid AND owner_id = ${scope.ownerId}::uuid FOR UPDATE
  `;
  if (
    !session ||
    !calendar ||
    !request ||
    request.base_version !== scope.baseVersion ||
    scope.baseVersion >= 2147483647
  )
    return "denied";
  const patch = storedChangeRequestPatchSchema.safeParse(request.patch);
  if (!patch.success) return "denied";
  const reassignment = patch.data.reassignment;
  const schedule = patch.data.schedule;
  const links = await tx.$queryRaw<
    Array<{ assistant_id: string; status: string; revision: number }>
  >`
    SELECT assistant_id, status::text AS status, revision FROM owner_assistant_links
    WHERE owner_id = ${scope.ownerId}::uuid AND (assistant_id = ${request.requester_id}::uuid
      OR assistant_id = ${reassignment?.targetAssigneeId ?? null}::uuid OR assistant_id IN (
      SELECT assignee_id FROM appointment_assignments WHERE owner_id = ${scope.ownerId}::uuid
        AND appointment_id = ${request.appointment_id}::uuid AND removed_at IS NULL
    )) ORDER BY assistant_id FOR UPDATE
  `;
  const [appointment] = await tx.$queryRaw<
    Array<{
      version: number;
      title: string;
      reason: string;
      place: string;
      visibility: string;
      starts_at: Date;
      ends_at: Date | null;
      time_zone: string;
      deleted_at: Date | null;
      cancelled_at: Date | null;
      completed_at: Date | null;
    }>
  >`
    SELECT version, title, reason, place, visibility, starts_at, ends_at, time_zone, deleted_at, cancelled_at, completed_at
    FROM timed_appointments WHERE id = ${request.appointment_id}::uuid AND owner_id = ${scope.ownerId}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${request.requester_id}::uuid) AND agenda_viewer_allowed(viewer_links, owner_id, ${reassignment?.targetAssigneeId ?? request.requester_id}::uuid) FOR UPDATE
  `;
  const assignments = await tx.$queryRaw<
    Array<{
      id: string;
      assignee_id: string;
      link_revision: number | null;
      completed_at: Date | null;
    }>
  >`
    SELECT id, assignee_id, link_revision, completed_at FROM appointment_assignments
    WHERE owner_id = ${scope.ownerId}::uuid AND appointment_id = ${request.appointment_id}::uuid
      AND removed_at IS NULL ORDER BY id FOR UPDATE
  `;
  await tx.$queryRaw`
    SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
    WHERE r.owner_id = ${scope.ownerId}::uuid AND r.appointment_id = ${request.appointment_id}::uuid
      AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL ORDER BY o.id FOR UPDATE OF o
  `;
  await tx.$queryRaw`
    SELECT id FROM scheduled_reminders WHERE owner_id = ${scope.ownerId}::uuid
      AND appointment_id = ${request.appointment_id}::uuid AND processed_at IS NULL AND cancelled_at IS NULL ORDER BY id FOR UPDATE
  `;
  if (!(await holdRpoWriteAuthority(tx))) return "denied";
  const now = clock(),
    requesterLink = links.find(
      (link) => link.assistant_id === request.requester_id,
    );
  if (
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime()) ||
    session.revoked_at ||
    session.expires_at <= now ||
    session.access_expires_at <= now ||
    !appointment ||
    appointment.version !== scope.baseVersion ||
    appointment.visibility !== "SHARED" ||
    appointment.deleted_at ||
    appointment.cancelled_at ||
    appointment.completed_at ||
    appointment.starts_at <= now ||
    request.status !== "PENDING" ||
    request.expires_at <= now ||
    !requesterLink ||
    requesterLink.status !== "ACTIVE" ||
    requesterLink.revision !== request.link_revision
  )
    return "denied";
  for (const assignment of assignments) {
    if (assignment.completed_at) return "denied";
    if (assignment.assignee_id === scope.ownerId) continue;
    const link = links.find(
      (item) => item.assistant_id === assignment.assignee_id,
    );
    if (
      !link ||
      link.status !== "ACTIVE" ||
      link.revision !== assignment.link_revision
    )
      return "denied";
  }
  const proposed = {
    title: patch.data.title ?? appointment.title,
    reason: patch.data.reason ?? appointment.reason,
    place: patch.data.place ?? appointment.place,
  };
  const changed =
    proposed.title !== appointment.title ||
    proposed.reason !== appointment.reason ||
    proposed.place !== appointment.place;
  const source = reassignment
    ? assignments.find((item) => item.id === reassignment.assignmentId)
    : undefined;
  const destination = reassignment
    ? links.find((item) => item.assistant_id === reassignment.targetAssigneeId)
    : undefined;
  const scheduleChanged =
    !!schedule &&
    (appointment.starts_at.getTime() !== Date.parse(schedule.startsAt) ||
      (appointment.ends_at?.getTime() ?? null) !==
        (schedule.endsAt ? Date.parse(schedule.endsAt) : null) ||
      appointment.time_zone !== schedule.timeZone);
  if (!changed && !reassignment && !scheduleChanged) return "denied";
  if (scheduleChanged && schedule) {
    const start = new Date(schedule.startsAt),
      end = schedule.endsAt ? new Date(schedule.endsAt) : null;
    if (start <= now) return "denied";
    const [overlap] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM timed_appointments WHERE owner_id = ${scope.ownerId}::uuid
        AND id <> ${request.appointment_id}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL AND (
          (ends_at IS NULL AND ${end}::timestamptz IS NULL AND starts_at = ${start}) OR
          (ends_at IS NULL AND ${end}::timestamptz IS NOT NULL AND starts_at >= ${start} AND starts_at < ${end}) OR
          (ends_at IS NOT NULL AND ${end}::timestamptz IS NULL AND ${start} >= starts_at AND ${start} < ends_at) OR
          (ends_at IS NOT NULL AND ${end}::timestamptz IS NOT NULL AND starts_at < ${end} AND ends_at > ${start})
        ) LIMIT 1
    `;
    if (overlap) return "denied";
  }
  if (reassignment) {
    if (
      !source ||
      !destination ||
      destination.status !== "ACTIVE" ||
      destination.revision !== reassignment.targetLinkRevision ||
      source.assignee_id === reassignment.targetAssigneeId ||
      assignments.some(
        (item) => item.assignee_id === reassignment.targetAssigneeId,
      )
    )
      return "denied";
    const [credential] = await tx.$queryRaw<Array<{ verified_at: Date }>>`
      SELECT verified_at FROM user_credentials WHERE user_id = ${reassignment.targetAssigneeId}::uuid FOR UPDATE
    `;
    if (!credential || credential.verified_at > now) return "denied";
  }
  const [uncertain] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT r.id FROM scheduled_reminders r LEFT JOIN reminder_outbox o ON o.reminder_id = r.id
    WHERE r.owner_id = ${scope.ownerId}::uuid AND r.appointment_id = ${request.appointment_id}::uuid
      AND r.cancelled_at IS NULL AND r.processed_at IS NULL
      AND (r.revision <> ${scope.baseVersion} OR r.due_at <= ${now} OR o.id IS NULL OR o.cancelled_at IS NOT NULL OR o.dispatched_at IS NOT NULL OR o.delivery_attempted_at IS NOT NULL)
    LIMIT 1
  `;
  if (uncertain) return "denied";
  const version = scope.baseVersion + 1;
  if (scheduleChanged) {
    await tx.$executeRaw`
      UPDATE reminder_outbox o SET cancelled_at = ${now} FROM scheduled_reminders r
      WHERE o.reminder_id = r.id AND r.owner_id = ${scope.ownerId}::uuid AND r.appointment_id = ${request.appointment_id}::uuid
        AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE scheduled_reminders SET cancelled_at = ${now} WHERE owner_id = ${scope.ownerId}::uuid
        AND appointment_id = ${request.appointment_id}::uuid AND processed_at IS NULL AND cancelled_at IS NULL
    `;
  }
  if (source) {
    // Cancel only the removed person's pending reminders. The replacement's
    // preferences require a separate, explicit owner confirmation.
    await tx.$executeRaw`
      UPDATE reminder_outbox o SET cancelled_at = ${now} FROM scheduled_reminders r
      WHERE o.reminder_id = r.id AND r.owner_id = ${scope.ownerId}::uuid AND r.appointment_id = ${request.appointment_id}::uuid
        AND r.recipient_id = ${source.assignee_id}::uuid AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE scheduled_reminders SET cancelled_at = ${now} WHERE owner_id = ${scope.ownerId}::uuid
        AND appointment_id = ${request.appointment_id}::uuid AND recipient_id = ${source.assignee_id}::uuid
        AND processed_at IS NULL AND cancelled_at IS NULL
    `;
  }
  await tx.$executeRaw`
    UPDATE reminder_outbox o SET reservation_digest = NULL, reservation_session_id = NULL, reserved_at = NULL, reserved_until = NULL
    FROM scheduled_reminders r WHERE o.reminder_id = r.id AND r.owner_id = ${scope.ownerId}::uuid
      AND r.appointment_id = ${request.appointment_id}::uuid AND r.revision = ${scope.baseVersion}
      AND r.processed_at IS NULL AND r.cancelled_at IS NULL AND o.dispatched_at IS NULL
      AND o.cancelled_at IS NULL AND o.delivery_attempted_at IS NULL
  `;
  await tx.$executeRaw`
    UPDATE scheduled_reminders SET revision = ${version} WHERE owner_id = ${scope.ownerId}::uuid
      AND appointment_id = ${request.appointment_id}::uuid AND revision = ${scope.baseVersion}
      AND processed_at IS NULL AND cancelled_at IS NULL
  `;
  await tx.$executeRaw`
    UPDATE timed_appointments SET title = ${proposed.title}, reason = ${proposed.reason},
      place = ${proposed.place}, starts_at = ${scheduleChanged && schedule ? new Date(schedule.startsAt) : appointment.starts_at},
      ends_at = ${scheduleChanged && schedule ? (schedule.endsAt ? new Date(schedule.endsAt) : null) : appointment.ends_at},
      time_zone = ${scheduleChanged && schedule ? schedule.timeZone : appointment.time_zone}, version = ${version}
    WHERE id = ${request.appointment_id}::uuid AND owner_id = ${scope.ownerId}::uuid AND version = ${scope.baseVersion}
  `;
  let newAssignmentId: string | null = null;
  if (source && reassignment && destination) {
    const assignmentId = randomUUID();
    newAssignmentId = assignmentId;
    await tx.$executeRaw`UPDATE appointment_assignments SET removed_at = ${now} WHERE id = ${source.id}::uuid AND removed_at IS NULL`;
    await tx.$executeRaw`
      INSERT INTO appointment_assignments (id, appointment_id, owner_id, assignee_id, link_revision, created_at)
      VALUES (${assignmentId}::uuid, ${request.appointment_id}::uuid, ${scope.ownerId}::uuid,
        ${reassignment.targetAssigneeId}::uuid, ${destination.revision}, ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_assignment_audit (id, assignment_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${source.id}::uuid, ${scope.ownerId}::uuid, 'REMOVE', ${now}),
        (${randomUUID()}::uuid, ${assignmentId}::uuid, ${scope.ownerId}::uuid, 'ASSIGN', ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO assignment_reminder_confirmations (assignment_id, owner_id, appointment_id, created_at)
      VALUES (${assignmentId}::uuid, ${scope.ownerId}::uuid, ${request.appointment_id}::uuid, ${now})
    `;
  }
  await tx.$executeRaw`
    INSERT INTO appointment_acknowledgments (assignment_id, revision, created_at)
    SELECT id, ${version}, ${now} FROM appointment_assignments
    WHERE owner_id = ${scope.ownerId}::uuid AND appointment_id = ${request.appointment_id}::uuid AND removed_at IS NULL
  `;
  await tx.$executeRaw`
    INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
    VALUES (${randomUUID()}::uuid, ${request.appointment_id}::uuid, ${scope.ownerId}::uuid, ${scope.ownerId}::uuid, 'EDIT', ${now})
  `;
  await tx.$executeRaw`
    INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
    SELECT id, owner_id, version, ${scope.ownerId}::uuid, 'EDIT', ${now}, to_jsonb(a)
    FROM timed_appointments a WHERE id = ${request.appointment_id}::uuid AND owner_id = ${scope.ownerId}::uuid
  `;
  await tx.$executeRaw`
    UPDATE appointment_change_requests SET status = 'APPLIED', resolved_at = ${now}, resolved_by = ${scope.ownerId}::uuid
    WHERE id = ${scope.requestId}::uuid AND owner_id = ${scope.ownerId}::uuid AND status = 'PENDING'
  `;
  await tx.$executeRaw`
    INSERT INTO appointment_change_request_audit (id, request_id, actor_id, operation, occurred_at)
    VALUES (${randomUUID()}::uuid, ${scope.requestId}::uuid, ${scope.ownerId}::uuid, 'APPLY', ${now})
  `;
  const notification = randomUUID();
  await tx.$executeRaw`
    INSERT INTO internal_notifications (id, recipient_id, change_request_id, kind, created_at)
    VALUES (${notification}::uuid, ${request.requester_id}::uuid, ${scope.requestId}::uuid, 'CHANGE_REQUEST_APPLIED', ${now})
  `;
  await tx.$executeRaw`INSERT INTO internal_notification_outbox (notification_id, created_at) VALUES (${notification}::uuid, ${now})`;
  if (source && reassignment && newAssignmentId) {
    // These inbox events contain no appointment data. Consumers must recheck
    // current resource access before resolving an event to appointment detail.
    for (const event of [
      {
        recipient: source.assignee_id,
        assignmentId: source.id,
        kind: "ASSIGNMENT_REASSIGNED_FROM",
      },
      {
        recipient: reassignment.targetAssigneeId,
        assignmentId: newAssignmentId,
        kind: "ASSIGNMENT_REASSIGNED_TO",
      },
      {
        recipient: scope.ownerId,
        assignmentId: newAssignmentId,
        kind: "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED",
      },
    ]) {
      const id = randomUUID();
      await tx.$executeRaw`
        INSERT INTO internal_notifications (id, recipient_id, change_request_id, assignment_id, kind, created_at)
        VALUES (${id}::uuid, ${event.recipient}::uuid, ${scope.requestId}::uuid, ${event.assignmentId}::uuid, ${event.kind}, ${now})
      `;
      await tx.$executeRaw`INSERT INTO internal_notification_outbox (notification_id, created_at) VALUES (${id}::uuid, ${now})`;
    }
  }
  return "applied";
};

// Compatible with the original text-only injection name; the resolver now
// atomically handles text, reassignment, or both in one appointment revision.
export const applyApprovedChange = applyApprovedTextChange;
