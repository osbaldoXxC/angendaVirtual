import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const text = z
  .string()
  .max(4096)
  .refine((value) => value.trim().length > 0);
const common = {
  requestKey: uuid,
  appointmentVersion: z.number().int().positive(),
};
const createBody = z.strictObject({ ...common, text });
const editBody = z.strictObject({
  ...common,
  commentVersion: z.number().int().positive().max(2147483646),
  text,
});
const deleteBody = z.strictObject({
  ...common,
  commentVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
});
const initial = "00000000-0000-0000-0000-000000000000";
const pageSize = 50;
type Scope = {
  ownerId: string;
  actorId: string;
  sessionId: string;
  linkRevision: number | null;
  version: number;
  visibility: string;
  epoch: number;
  startsAt: Date;
  deletedAt: Date | null;
  cancelledAt: Date | null;
  completedAt: Date | null;
};

async function lockScope(
  tx: Prisma.TransactionClient,
  token: unknown,
  appointmentId: string,
  clock: () => Date,
): Promise<Scope | null> {
  const actor = await authenticateAccessToken(tx, token, clock);
  if (!actor) return null;
  const [candidate] = await tx.$queryRaw<Array<{ owner_id: string }>>`
    SELECT owner_id FROM timed_appointments WHERE id = ${appointmentId}::uuid
  `;
  if (!candidate) return null;
  const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM calendars WHERE owner_id = ${candidate.owner_id}::uuid FOR UPDATE
  `;
  if (!calendar) return null;
  let linkRevision: number | null = null;
  if (candidate.owner_id !== actor.userId) {
    const [link] = await tx.$queryRaw<
      Array<{ status: string; revision: number }>
    >`
      SELECT status::text AS status, revision FROM owner_assistant_links
      WHERE owner_id = ${candidate.owner_id}::uuid AND assistant_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!link || link.status !== "ACTIVE") return null;
    linkRevision = link.revision;
  }
  const [a] = await tx.$queryRaw<
    Array<{
      version: number;
      visibility: string;
      visibility_epoch: number;
      starts_at: Date;
      deleted_at: Date | null;
      cancelled_at: Date | null;
      completed_at: Date | null;
    }>
  >`
    SELECT version, visibility, visibility_epoch, starts_at, deleted_at, cancelled_at, completed_at
    FROM timed_appointments WHERE id = ${appointmentId}::uuid AND owner_id = ${candidate.owner_id}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${actor.userId}::uuid) FOR UPDATE
  `;
  if (
    !a ||
    a.deleted_at ||
    (candidate.owner_id !== actor.userId && a.visibility !== "SHARED")
  )
    return null;
  return {
    ownerId: candidate.owner_id,
    actorId: actor.userId,
    sessionId: actor.sessionId,
    linkRevision,
    version: a.version,
    visibility: a.visibility,
    epoch: a.visibility_epoch,
    startsAt: a.starts_at,
    deletedAt: a.deleted_at,
    cancelledAt: a.cancelled_at,
    completedAt: a.completed_at,
  };
}

/** Returns current comment text only, never revision history or deleted rows. */
export async function listAppointmentComments(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  cursor: string | null,
  clock: () => Date,
) {
  const target = uuid.safeParse(appointmentId);
  const position =
    cursor === null
      ? { success: true as const, data: initial }
      : uuid.safeParse(cursor);
  if (!target.success || !position.success)
    return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const scope = await lockScope(tx, token, target.data, clock);
    if (!scope) return { status: "not-found" as const };
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        author_id: string;
        body: string;
        version: number;
        created_at: Date;
        updated_at: Date;
      }>
    >`
      SELECT c.id, c.author_id, c.body, c.version, c.created_at, c.updated_at FROM appointment_comments c
      WHERE c.owner_id = ${scope.ownerId}::uuid AND c.appointment_id = ${target.data}::uuid
        AND c.deleted_at IS NULL AND c.id > ${position.data}::uuid
        AND (${scope.actorId}::uuid = ${scope.ownerId}::uuid OR (
          c.visibility_epoch = ${scope.epoch} AND EXISTS (
            SELECT 1 FROM appointment_comment_audience v WHERE v.comment_id = c.id
              AND v.assistant_id = ${scope.actorId}::uuid AND v.link_revision = ${scope.linkRevision}
          )))
      ORDER BY c.id LIMIT ${pageSize + 1} FOR SHARE OF c
    `;
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== scope.sessionId)
      return { status: "unauthorized" as const };
    const page = rows.slice(0, pageSize);
    return {
      status: "ok" as const,
      items: page.map((row) => ({
        id: row.id,
        authorId: row.author_id,
        text: row.body,
        version: row.version,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      nextCursor: rows.length > pageSize ? page[page.length - 1].id : null,
    };
  });
}

/** Creates or changes a comment only under live, locked access and RPO. */
export async function mutateAppointmentComment(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  action: "CREATE" | "EDIT" | "DELETE",
  commentId: string | null,
  body: unknown,
  clock: () => Date,
) {
  const target = uuid.safeParse(appointmentId);
  const comment = action === "CREATE" ? null : uuid.safeParse(commentId);
  const parsed =
    action === "CREATE"
      ? createBody.safeParse(body)
      : action === "EDIT"
        ? editBody.safeParse(body)
        : deleteBody.safeParse(body);
  if (!target.success || (comment && !comment.success) || !parsed.success)
    return { status: "invalid" as const };
  const data = parsed.data;
  const selectedComment = comment?.success ? comment.data : null;
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        appointmentId: target.data,
        action,
        commentId: selectedComment,
        data,
      }),
    )
    .digest("hex");
  return mutateCollaboration(prisma, async (tx, admit) => {
    const scope = await lockScope(tx, token, target.data, clock);
    if (!scope) return { status: "not-found" as const };
    await admit();
    const [prior] = await tx.$queryRaw<
      Array<{
        comment_id: string;
        operation: string;
        payload_digest: string;
        result_version: number;
      }>
    >`
      SELECT comment_id, operation, payload_digest, result_version FROM appointment_comment_receipts
      WHERE actor_id = ${scope.actorId}::uuid AND request_key = ${data.requestKey}::uuid
    `;
    if (prior) {
      const current = await authenticateAccessToken(tx, token, clock);
      if (!current || current.sessionId !== scope.sessionId)
        return { status: "unauthorized" as const };
      return prior.operation === action && prior.payload_digest === digest
        ? {
            status: "replayed" as const,
            id: prior.comment_id,
            version: prior.result_version,
          }
        : { status: "idempotency-conflict" as const };
    }
    let old: { version: number; deleted_at: Date | null } | undefined;
    if (selectedComment !== null) {
      [old] = await tx.$queryRaw<
        Array<{ version: number; deleted_at: Date | null }>
      >`
        SELECT c.version, c.deleted_at FROM appointment_comments c
        WHERE c.id = ${selectedComment}::uuid AND c.owner_id = ${scope.ownerId}::uuid
          AND c.appointment_id = ${target.data}::uuid AND c.author_id = ${scope.actorId}::uuid
          AND (${scope.actorId}::uuid = ${scope.ownerId}::uuid OR (c.visibility_epoch = ${scope.epoch} AND EXISTS (
            SELECT 1 FROM appointment_comment_audience v WHERE v.comment_id = c.id
              AND v.assistant_id = ${scope.actorId}::uuid AND v.link_revision = ${scope.linkRevision}
          ))) FOR UPDATE OF c
      `;
      if (!old) return { status: "not-found" as const };
    }
    const current = await authenticateAccessToken(tx, token, clock);
    const now = clock();
    if (!current || current.sessionId !== scope.sessionId)
      return { status: "unauthorized" as const };
    if (scope.version !== data.appointmentVersion)
      return { status: "version-conflict" as const };
    if (scope.cancelledAt || scope.completedAt || scope.startsAt <= now)
      return { status: "unavailable" as const };
    if (
      old &&
      (old.deleted_at ||
        !("commentVersion" in data) ||
        old.version !== data.commentVersion)
    )
      return { status: "version-conflict" as const };
    const id = selectedComment ?? randomUUID(),
      version = old ? old.version + 1 : 1;
    const commentText = "text" in data ? data.text : null;
    if (action === "CREATE") {
      await tx.$executeRaw`
        INSERT INTO appointment_comments (id, owner_id, appointment_id, author_id, visibility_epoch, body, version, created_at, updated_at)
        VALUES (${id}::uuid, ${scope.ownerId}::uuid, ${target.data}::uuid, ${scope.actorId}::uuid, ${scope.epoch}, ${commentText}, 1, ${now}, ${now})
      `;
      if (scope.visibility === "SHARED")
        await tx.$executeRaw`
        INSERT INTO appointment_comment_audience (comment_id, assistant_id, link_revision)
        SELECT ${id}::uuid, assistant_id, revision FROM owner_assistant_links
        WHERE owner_id = ${scope.ownerId}::uuid AND status = 'ACTIVE' AND EXISTS (SELECT 1 FROM timed_appointments a WHERE a.id = ${target.data}::uuid AND a.owner_id = ${scope.ownerId}::uuid AND agenda_viewer_allowed(a.viewer_links, a.owner_id, assistant_id))
      `;
    } else if (action === "EDIT") {
      await tx.$executeRaw`UPDATE appointment_comments SET body = ${commentText}, version = ${version}, updated_at = ${now} WHERE id = ${id}::uuid`;
    } else {
      await tx.$executeRaw`UPDATE appointment_comments SET deleted_at = ${now}, version = ${version}, updated_at = ${now} WHERE id = ${id}::uuid`;
    }
    await tx.$executeRaw`
      INSERT INTO appointment_comment_revisions (comment_id, version, body, created_at)
      VALUES (${id}::uuid, ${version}, ${commentText}, ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_comment_audit (id, comment_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${id}::uuid, ${scope.actorId}::uuid, ${action}, ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO appointment_comment_receipts (actor_id, request_key, comment_id, operation, payload_digest, result_version)
      VALUES (${scope.actorId}::uuid, ${data.requestKey}::uuid, ${id}::uuid, ${action}, ${digest}, ${version})
    `;
    return { status: "applied" as const, id, version };
  });
}
