import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import type { VerifyRecoverableRpo } from "./timed-appointment-service.js";
import { mutateCollaboration } from "./collaboration-mutation.js";
import { changeRequestPatchSchema } from "./change-request-patch.js";

const uuid = z.uuid();
const field = z.string().trim().min(1).max(4096);
const createSchema = z.strictObject({
  appointmentId: uuid,
  requestKey: uuid,
  baseVersion: z.number().int().positive(),
  patch: changeRequestPatchSchema,
});
const resolveSchema = z.strictObject({
  requestId: uuid,
  reason: field.optional(),
});
const LEASE_MS = 168 * 60 * 60 * 1000;

type Result =
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "not-found"
        | "unavailable"
        | "version-conflict"
        | "state-conflict"
        | "expired"
        | "idempotency-conflict";
    }
  | { status: "created" | "replayed"; requestId: string; expiresAt: Date }
  | { status: "resolved" | "resolution-replayed" };

type EventScope = { owner_id: string; id: string };
type Link = { revision: number; status: string };
type Event = {
  version: number;
  visibility: string;
  starts_at: Date;
  cancelled_at: Date | null;
  deleted_at: Date | null;
  completed_at: Date | null;
};

/** Only shared, future, active appointments with an active assistant link. */
export async function createAppointmentChangeRequest(
  database: PrismaClient,
  accessToken: unknown,
  body: unknown,
  clock: () => Date,
  _verifyRecoverableRpo?: VerifyRecoverableRpo,
): Promise<Result> {
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const input = parsed.data;
  const digest = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  return mutateCollaboration<Result>(database, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    // Preliminary lookup selects a lock scope only; it is never returned to the caller.
    const scope = await tx.$queryRaw<EventScope[]>`
      SELECT id, owner_id FROM timed_appointments WHERE id = ${input.appointmentId}::uuid
    `;
    if (!scope[0] || scope[0].owner_id === actor.userId)
      return { status: "not-found" };
    const ownerId = scope[0].owner_id;
    await tx.$queryRaw`SELECT id FROM calendars WHERE owner_id = ${ownerId}::uuid FOR UPDATE`;
    const reassignment = input.patch.reassignment;
    // The preliminary assignment lookup selects lock scope only; all
    // authorization and state are checked again after acquiring the locks.
    const [sourceScope] = reassignment
      ? await tx.$queryRaw<Array<{ assignee_id: string }>>`
      SELECT assignee_id FROM appointment_assignments WHERE id = ${reassignment.assignmentId}::uuid
        AND owner_id = ${ownerId}::uuid AND appointment_id = ${input.appointmentId}::uuid
    `
      : [];
    const links = await tx.$queryRaw<Array<Link & { assistant_id: string }>>`
      SELECT assistant_id, status, revision FROM owner_assistant_links
      WHERE owner_id = ${ownerId}::uuid AND (assistant_id = ${actor.userId}::uuid
        OR assistant_id = ${reassignment?.targetAssigneeId ?? null}::uuid
        OR assistant_id = ${sourceScope?.assignee_id ?? null}::uuid)
      ORDER BY assistant_id FOR UPDATE
    `;
    const events = await tx.$queryRaw<Event[]>`
      SELECT version, visibility, starts_at, cancelled_at, deleted_at, completed_at FROM timed_appointments
      WHERE id = ${input.appointmentId}::uuid AND owner_id = ${ownerId}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${actor.userId}::uuid) AND agenda_viewer_allowed(viewer_links, owner_id, ${reassignment?.targetAssigneeId ?? actor.userId}::uuid) FOR UPDATE
    `;
    const requesterLink = links.find(
      (link) => link.assistant_id === actor.userId,
    );
    if (
      !requesterLink ||
      requesterLink.status !== "ACTIVE" ||
      !events[0] ||
      events[0].visibility !== "SHARED"
    )
      return { status: "not-found" };
    if (reassignment) {
      const [source] = await tx.$queryRaw<
        Array<{
          assignee_id: string;
          link_revision: number | null;
          completed_at: Date | null;
        }>
      >`
        SELECT assignee_id, link_revision, completed_at FROM appointment_assignments
        WHERE id = ${reassignment.assignmentId}::uuid AND owner_id = ${ownerId}::uuid
          AND appointment_id = ${input.appointmentId}::uuid AND removed_at IS NULL FOR UPDATE
      `;
      const destination = links.find(
        (link) => link.assistant_id === reassignment.targetAssigneeId,
      );
      const sourceLink =
        source &&
        links.find((link) => link.assistant_id === source.assignee_id);
      if (
        !source ||
        source.completed_at ||
        source.assignee_id !== sourceScope?.assignee_id ||
        (source.assignee_id !== ownerId &&
          (!sourceLink ||
            sourceLink.status !== "ACTIVE" ||
            sourceLink.revision !== source.link_revision)) ||
        !destination ||
        destination.status !== "ACTIVE" ||
        source.assignee_id === reassignment.targetAssigneeId
      )
        return { status: "not-found" };
      const [existing] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM appointment_assignments WHERE owner_id = ${ownerId}::uuid AND appointment_id = ${input.appointmentId}::uuid
          AND assignee_id = ${reassignment.targetAssigneeId}::uuid AND removed_at IS NULL FOR UPDATE
      `;
      if (existing) return { status: "state-conflict" };
    }
    await admit();
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const previous = await tx.$queryRaw<
      Array<{
        id: string;
        payload_digest: string;
        expires_at: Date;
        link_revision: number;
      }>
    >`
      SELECT id, payload_digest, expires_at, link_revision FROM appointment_change_requests
      WHERE owner_id = ${ownerId}::uuid AND requester_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (previous.length && previous[0].link_revision !== requesterLink.revision)
      return { status: "not-found" };
    if (previous.length)
      return previous[0].payload_digest === digest
        ? {
            status: "replayed",
            requestId: previous[0].id,
            expiresAt: previous[0].expires_at,
          }
        : { status: "idempotency-conflict" };
    const now = clock();
    if (
      events[0].cancelled_at ||
      events[0].deleted_at ||
      events[0].completed_at ||
      events[0].starts_at <= now
    )
      return { status: "state-conflict" };
    if (input.patch.schedule && new Date(input.patch.schedule.startsAt) <= now)
      return { status: "state-conflict" };
    if (events[0].version !== input.baseVersion)
      return { status: "version-conflict" };
    const requestId = randomUUID();
    const expiresAt = new Date(now.getTime() + LEASE_MS);
    const targetLinkRevision = reassignment
      ? links.find(
          (link) => link.assistant_id === reassignment.targetAssigneeId,
        )?.revision
      : undefined;
    if (reassignment && !targetLinkRevision) return { status: "not-found" };
    const payload = JSON.stringify(
      reassignment
        ? {
            ...input.patch,
            reassignment: { ...reassignment, targetLinkRevision },
          }
        : input.patch,
    );
    await tx.$executeRaw`
      INSERT INTO appointment_change_requests (id, owner_id, appointment_id, requester_id, link_revision,
        base_version, request_key, payload_digest, patch, status, created_at, expires_at)
      VALUES (${requestId}::uuid, ${ownerId}::uuid, ${input.appointmentId}::uuid, ${actor.userId}::uuid,
        ${requesterLink.revision}, ${input.baseVersion}, ${input.requestKey}::uuid, ${digest}, ${payload}::jsonb,
        'PENDING', ${now}, ${expiresAt})
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_change_request_audit (id, request_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${requestId}::uuid, ${actor.userId}::uuid, 'CREATE', ${now})
    `;
    const notificationId = randomUUID();
    await tx.$executeRaw`
      INSERT INTO internal_notifications (id, recipient_id, change_request_id, kind, created_at)
      VALUES (${notificationId}::uuid, ${ownerId}::uuid, ${requestId}::uuid, 'CHANGE_REQUEST_CREATED', ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO internal_notification_outbox (notification_id, created_at)
      VALUES (${notificationId}::uuid, ${now})
    `;
    return { status: "created", requestId, expiresAt };
  });
}

type RequestScope = {
  owner_id: string;
  appointment_id: string;
  requester_id: string;
};
type LockedRequest = {
  status: string;
  expires_at: Date;
  base_version: number;
  link_revision: number;
  resolved_by: string | null;
  reason: string | null;
};

/** Reject as original owner or withdraw as requester, with no appointment mutation. */
export async function resolveAppointmentChangeRequest(
  database: PrismaClient,
  accessToken: unknown,
  action: "REJECT" | "WITHDRAW",
  body: unknown,
  clock: () => Date,
  _verifyRecoverableRpo?: VerifyRecoverableRpo,
): Promise<Result> {
  const parsed = resolveSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const { requestId, reason } = parsed.data;
  return mutateCollaboration<Result>(database, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const scope = await tx.$queryRaw<RequestScope[]>`
      SELECT owner_id, appointment_id, requester_id FROM appointment_change_requests
      WHERE id = ${requestId}::uuid
        AND (${action} = 'REJECT' AND owner_id = ${actor.userId}::uuid
          OR ${action} = 'WITHDRAW' AND requester_id = ${actor.userId}::uuid)
    `;
    if (!scope[0]) return { status: "not-found" };
    const {
      owner_id: ownerId,
      appointment_id: appointmentId,
      requester_id: requesterId,
    } = scope[0];
    await tx.$queryRaw`SELECT id FROM calendars WHERE owner_id = ${ownerId}::uuid FOR UPDATE`;
    const links = await tx.$queryRaw<Link[]>`
      SELECT status, revision FROM owner_assistant_links
      WHERE owner_id = ${ownerId}::uuid AND assistant_id = ${requesterId}::uuid FOR UPDATE
    `;
    const events = await tx.$queryRaw<Event[]>`
      SELECT version, visibility, starts_at, cancelled_at, deleted_at, completed_at FROM timed_appointments
      WHERE id = ${appointmentId}::uuid AND owner_id = ${ownerId}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${requesterId}::uuid) FOR UPDATE
    `;
    const requests = await tx.$queryRaw<LockedRequest[]>`
      SELECT status, expires_at, base_version, link_revision, resolved_by, reason
      FROM appointment_change_requests WHERE id = ${requestId}::uuid AND owner_id = ${ownerId}::uuid FOR UPDATE
    `;
    if (
      !events[0] ||
      !requests[0] ||
      !links[0] ||
      links[0].status !== "ACTIVE" ||
      links[0].revision !== requests[0].link_revision ||
      events[0].visibility !== "SHARED"
    )
      return { status: "not-found" };
    await admit();
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const request = requests[0];
    const desired = action === "REJECT" ? "REJECTED" : "WITHDRAWN";
    if (request.status !== "PENDING")
      return request.status === desired &&
        request.resolved_by === actor.userId &&
        request.reason === (reason ?? null)
        ? { status: "resolution-replayed" }
        : { status: "state-conflict" };
    const now = clock();
    if (request.expires_at <= now) return { status: "expired" };
    if (
      events[0].cancelled_at ||
      events[0].deleted_at ||
      events[0].completed_at
    )
      return { status: "state-conflict" };
    if (action === "REJECT" && events[0].version !== request.base_version)
      return { status: "version-conflict" };
    await tx.$executeRaw`
      UPDATE appointment_change_requests SET status = ${desired}, resolved_at = ${now},
        resolved_by = ${actor.userId}::uuid, reason = ${reason ?? null}
      WHERE id = ${requestId}::uuid AND owner_id = ${ownerId}::uuid
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_change_request_audit (id, request_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${requestId}::uuid, ${actor.userId}::uuid, ${action}, ${now})
    `;
    // A neutral inbox event and its outbox intent are committed with the
    // terminal transition. Replays return above and cannot duplicate either.
    const notificationId = randomUUID();
    const recipientId = action === "REJECT" ? requesterId : ownerId;
    const kind =
      action === "REJECT"
        ? "CHANGE_REQUEST_REJECTED"
        : "CHANGE_REQUEST_WITHDRAWN";
    await tx.$executeRaw`
      INSERT INTO internal_notifications (id, recipient_id, change_request_id, kind, created_at)
      VALUES (${notificationId}::uuid, ${recipientId}::uuid, ${requestId}::uuid, ${kind}, ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO internal_notification_outbox (notification_id, created_at)
      VALUES (${notificationId}::uuid, ${now})
    `;
    return { status: "resolved" };
  });
}

/** APPROVAL requires its own one-use, purpose-bound challenge; no such service is integrated. */
export function approveAppointmentChangeRequest(): {
  status: "approval-unavailable";
} {
  return { status: "approval-unavailable" };
}
