import { reassignmentTargets } from "./team-directory.js";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const first = "00000000-0000-0000-0000-000000000000";
const pageSize = 50;
type Row = {
  id: string;
  owner_id: string;
  title: string;
  reason: string;
  place: string;
  address: string | null;
  modality: string;
  custom_modality_name: string | null;
  meeting_link: string | null;
  phone_number: string | null;
  priority: string;
  time_zone: string;
  starts_at: Date;
  ends_at: Date | null;
  version: number;
  cancelled_at: Date | null;
  completed_at: Date | null;
  assignment_id: string | null;
  assignment_completed_at: Date | null;
  ack_revision: number | null;
  acknowledged_at: Date | null;
};

/** Owner selection is an untrusted filter; the current link is authoritative. */
export async function querySharedAgenda(
  prisma: PrismaClient,
  accessToken: unknown,
  ownerId: string,
  clock: () => Date,
  query:
    { kind: "list"; cursor: string | null } | { kind: "detail"; id: string },
) {
  const owner = uuid.safeParse(ownerId);
  const parsed =
    query.kind === "detail"
      ? uuid.safeParse(query.id)
      : query.cursor === null
        ? { success: true as const, data: first }
        : uuid.safeParse(query.cursor);
  if (!owner.success || !parsed.success) return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" as const };
    if (actor.userId === owner.data) return { status: "not-found" as const };
    const [link] = await tx.$queryRaw<
      Array<{ status: string; revision: number }>
    >`
      SELECT status::text AS status, revision FROM owner_assistant_links
      WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid FOR SHARE
    `;
    if (!link || link.status !== "ACTIVE") {
      const current = await authenticateAccessToken(tx, accessToken, clock);
      return current?.sessionId === actor.sessionId
        ? { status: "not-found" as const }
        : { status: "unauthorized" as const };
    }
    const target = query.kind === "detail" ? parsed.data : null;
    const cursor = query.kind === "list" ? parsed.data : first;
    const rows = await tx.$queryRaw<Row[]>`
      SELECT a.id, a.owner_id, a.title, a.reason, a.place, a.address, a.modality, a.custom_modality_name, a.meeting_link, a.phone_number, a.priority,
        a.time_zone, a.starts_at, a.ends_at, a.version, a.cancelled_at, a.completed_at,
        x.id AS assignment_id, x.completed_at AS assignment_completed_at, k.revision AS ack_revision, k.acknowledged_at
      FROM timed_appointments a
      LEFT JOIN appointment_assignments x ON x.appointment_id = a.id AND x.owner_id = a.owner_id
        AND x.assignee_id = ${actor.userId}::uuid AND x.removed_at IS NULL AND x.link_revision = ${link.revision}
      LEFT JOIN appointment_acknowledgments k ON k.assignment_id = x.id AND k.revision = a.version
      WHERE a.owner_id = ${owner.data}::uuid AND a.visibility = 'SHARED' AND agenda_viewer_allowed(a.viewer_links, a.owner_id, ${actor.userId}::uuid) AND a.deleted_at IS NULL
        AND (${target}::uuid IS NULL OR a.id = ${target}::uuid)
        AND (${target}::uuid IS NOT NULL OR a.id > ${cursor}::uuid)
      ORDER BY a.id LIMIT ${query.kind === "detail" ? 1 : pageSize + 1} FOR SHARE OF a
    `;
    const targets =
      query.kind === "detail" &&
      rows[0]?.assignment_id &&
      !rows[0].assignment_completed_at
        ? await reassignmentTargets(
            tx,
            owner.data,
            actor.userId,
            query.id,
            clock(),
          )
        : [];
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    if (query.kind === "detail" && !rows.length)
      return { status: "not-found" as const };
    const page = rows.slice(0, pageSize);
    const items = page.map((row) => ({
      id: row.id,
      ownerId: row.owner_id,
      title: row.title,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      timeZone: row.time_zone,
      priority: row.priority,
      version: row.version,
      cancelledAt: row.cancelled_at,
      completedAt: row.completed_at,
      assignment:
        row.assignment_id === null
          ? null
          : {
              id: row.assignment_id,
              acknowledgment:
                row.ack_revision === null
                  ? "unavailable"
                  : row.acknowledged_at
                    ? "acknowledged"
                    : "pending",
              acknowledgedAt: row.acknowledged_at,
              completedAt: row.assignment_completed_at,
            },
      ...(query.kind === "detail"
        ? {
            reassignmentTargets: targets,
            reason: row.reason,
            place: row.place,
            address: row.address,
            modality: row.modality,
            customModalityName: row.custom_modality_name,
            meetingLink: row.meeting_link,
            phoneNumber: row.phone_number,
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
