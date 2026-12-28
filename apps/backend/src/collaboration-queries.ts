import { teamAlias } from "./team-directory.js";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const first = "00000000-0000-0000-0000-000000000000";
const pageSize = 50;

/** Lists only current links in which the authenticated account participates. */
export async function listOwnAssistantLinks(
  prisma: PrismaClient,
  accessToken: unknown,
  cursor: string | null,
  clock: () => Date,
) {
  const parsed =
    cursor === null
      ? { success: true as const, data: first }
      : uuid.safeParse(cursor);
  if (!parsed.success) return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" as const };
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        owner_id: string;
        assistant_id: string;
        username: string | null;
        thumbnail: Uint8Array | null;
        revision: number;
      }>
    >`
      SELECT l.id, l.owner_id, l.assistant_id, l.revision, p.username,p.thumbnail
      FROM owner_assistant_links l
      LEFT JOIN user_profiles p ON p.user_id=CASE WHEN l.owner_id=${actor.userId}::uuid THEN l.assistant_id ELSE l.owner_id END
      WHERE status = 'ACTIVE' AND (owner_id = ${actor.userId}::uuid OR assistant_id = ${actor.userId}::uuid)
        AND l.id > ${parsed.data}::uuid ORDER BY l.id LIMIT ${pageSize + 1} FOR SHARE OF l
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const page = rows.slice(0, pageSize);
    return {
      status: "ok" as const,
      items: page.map((row) => ({
        id: row.id,
        ownerId: row.owner_id,
        assistantId: row.assistant_id,
        alias: teamAlias(
          row.owner_id,
          row.owner_id === actor.userId ? row.assistant_id : row.owner_id,
          row.username,
        ),
        ...(row.thumbnail
          ? { thumbnail: Buffer.from(row.thumbnail).toString("base64") }
          : {}),
        revision: row.revision,
        role: row.owner_id === actor.userId ? "OWNER" : "ASSISTANT",
      })),
      nextCursor: rows.length > pageSize ? page[page.length - 1].id : null,
    };
  });
}

function proposalAlias(owner: string, patch: unknown) {
  const id = (patch as { reassignment?: { targetAssigneeId?: unknown } } | null)
    ?.reassignment?.targetAssigneeId;
  return typeof id === "string" && uuid.safeParse(id).success
    ? teamAlias(owner, id)
    : undefined;
}
type RequestRow = {
  username: string | null;
  id: string;
  owner_id: string;
  requester_id: string;
  appointment_id: string;
  base_version: number;
  status: string;
  created_at: Date;
  expires_at: Date;
  resolved_at: Date | null;
  patch: unknown;
  reason: string | null;
  current_title: string;
  current_reason: string;
  current_place: string;
  current_version: number;
  current_starts_at: Date;
  current_ends_at: Date | null;
  current_time_zone: string;
};

/** Owner history is retained; requesters require the same current link and a shared, undeleted appointment. */
export async function queryOwnChangeRequests(
  prisma: PrismaClient,
  accessToken: unknown,
  clock: () => Date,
  query:
    { kind: "list"; cursor: string | null } | { kind: "detail"; id: string },
) {
  const parsed =
    query.kind === "detail"
      ? uuid.safeParse(query.id)
      : query.cursor === null
        ? { success: true as const, data: first }
        : uuid.safeParse(query.cursor);
  if (!parsed.success) return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" as const };
    const target = query.kind === "detail" ? parsed.data : null;
    const cursor = query.kind === "list" ? parsed.data : first;
    const rows = await tx.$queryRaw<RequestRow[]>`
      SELECT p.username, r.id, r.owner_id, r.requester_id, r.appointment_id, r.base_version, r.status,
        r.created_at, r.expires_at, r.resolved_at, r.patch, r.reason,
        a.title AS current_title, a.reason AS current_reason, a.place AS current_place, a.version AS current_version, a.starts_at AS current_starts_at, a.ends_at AS current_ends_at, a.time_zone AS current_time_zone
      FROM appointment_change_requests r
      JOIN timed_appointments a ON a.id = r.appointment_id AND a.owner_id = r.owner_id
      JOIN owner_assistant_links l ON l.owner_id = r.owner_id AND l.assistant_id = r.requester_id
      LEFT JOIN user_profiles p ON l.status='ACTIVE' AND l.revision=r.link_revision
        AND p.user_id=CASE WHEN r.owner_id=${actor.userId}::uuid THEN r.requester_id ELSE r.owner_id END
      WHERE (r.owner_id = ${actor.userId}::uuid OR
        (r.requester_id = ${actor.userId}::uuid AND l.status = 'ACTIVE' AND l.revision = r.link_revision
          AND a.visibility = 'SHARED' AND agenda_viewer_allowed(a.viewer_links, a.owner_id, ${actor.userId}::uuid) AND a.deleted_at IS NULL))
        AND (${target}::uuid IS NULL OR r.id = ${target}::uuid)
        AND (${target}::uuid IS NOT NULL OR r.id > ${cursor}::uuid)
      ORDER BY r.id LIMIT ${query.kind === "detail" ? 1 : pageSize + 1} FOR SHARE OF r, a, l
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const now = clock();
    if (query.kind === "detail" && !rows.length)
      return { status: "not-found" as const };
    const page = rows.slice(0, pageSize);
    const items = page.map((row) => ({
      id: row.id,
      ownerId: row.owner_id,
      requesterId: row.requester_id,
      role: row.owner_id === actor.userId ? "OWNER" : "REQUESTER",
      appointmentId: row.appointment_id,
      appointmentTitle: row.current_title,
      alias: teamAlias(
        row.owner_id,
        row.owner_id === actor.userId ? row.requester_id : row.owner_id,
        row.username,
      ),
      baseVersion: row.base_version,
      status:
        row.status === "PENDING" && row.expires_at <= now
          ? "EXPIRED"
          : row.status,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      resolvedAt: row.resolved_at,
      ...(query.kind === "detail"
        ? {
            patch: row.patch,
            targetAlias: proposalAlias(row.owner_id, row.patch),
            reason: row.reason,
            current: {
              title: row.current_title,
              reason: row.current_reason,
              place: row.current_place,
              version: row.current_version,
              startsAt: row.current_starts_at,
              endsAt: row.current_ends_at,
              timeZone: row.current_time_zone,
            },
            versionMatches: row.current_version === row.base_version,
          }
        : {}),
    }));
    return {
      status: "ok" as const,
      items,
      nextCursor: rows.length > pageSize ? page[page.length - 1].id : null,
    };
  });
}
