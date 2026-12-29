import { reassignmentTargets } from "./team-directory.js";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const first = "00000000-0000-0000-0000-000000000000";
const pageSize = 50;
type Row = {
  assignment_id: string;
  owner_id: string;
  appointment_id: string;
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
  cancelled_at: Date | null;
  completed_at: Date | null;
  version: number;
  assignment_completed_at: Date | null;
  ack_revision: number | null;
  acknowledged_at: Date | null;
};

/** A restricted assigned view; it does not replace access to all shared appointments. */
export async function queryAssignedAgenda(
  prisma: PrismaClient,
  accessToken: unknown,
  clock: () => Date,
  ownerId: string,
  query:
    { kind: "list"; cursor: string | null } | { kind: "detail"; id: string },
) {
  const parsed =
    query.kind === "detail"
      ? id.safeParse(query.id)
      : query.cursor === null
        ? { success: true as const, data: first }
        : id.safeParse(query.cursor);
  const owner = id.safeParse(ownerId);
  if (!parsed.success || !owner.success) return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [link] = await tx.$queryRaw<Array<{ status: string }>>`
      SELECT status::text AS status FROM owner_assistant_links
      WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid FOR SHARE
    `;
    if (!link || link.status !== "ACTIVE" || owner.data === actor.userId) {
      const current = await authenticateAccessToken(tx, accessToken, clock);
      return current?.sessionId === actor.sessionId
        ? { status: "not-found" as const }
        : { status: "unauthorized" as const };
    }
    const target = query.kind === "detail" ? parsed.data : null;
    const cursor = query.kind === "list" ? parsed.data : first;
    const rows = await tx.$queryRaw<Row[]>`
      SELECT x.id AS assignment_id, a.owner_id, a.id AS appointment_id, a.title, a.reason,
        a.place, a.address, a.modality, a.custom_modality_name, a.meeting_link, a.phone_number, a.priority, a.time_zone, a.starts_at, a.ends_at,
        a.cancelled_at, a.completed_at, a.version, x.completed_at AS assignment_completed_at, k.revision AS ack_revision, k.acknowledged_at
      FROM appointment_assignments x
      JOIN timed_appointments a ON a.id = x.appointment_id AND a.owner_id = x.owner_id
      JOIN owner_assistant_links l ON l.owner_id = x.owner_id AND l.assistant_id = x.assignee_id
      LEFT JOIN appointment_acknowledgments k ON k.assignment_id = x.id AND k.revision = a.version
      WHERE x.assignee_id = ${actor.userId}::uuid AND x.owner_id = ${owner.data}::uuid
        AND x.removed_at IS NULL AND l.status = 'ACTIVE' AND l.revision = x.link_revision
        AND a.visibility = 'SHARED' AND agenda_viewer_allowed(a.viewer_links, a.owner_id, ${actor.userId}::uuid) AND a.deleted_at IS NULL
        AND (${target}::uuid IS NULL OR a.id = ${target}::uuid)
        AND (${target}::uuid IS NOT NULL OR x.id > ${cursor}::uuid)
      ORDER BY x.id LIMIT ${query.kind === "detail" ? 1 : pageSize + 1} FOR SHARE OF x, a, l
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
      id: row.appointment_id,
      assignmentId: row.assignment_id,
      ownerId: row.owner_id,
      title: row.title,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      timeZone: row.time_zone,
      priority: row.priority,
      version: row.version,
      cancelledAt: row.cancelled_at,
      completedAt: row.completed_at,
      acknowledgment:
        row.ack_revision === null
          ? "unavailable"
          : row.acknowledged_at
            ? "acknowledged"
            : "pending",
      acknowledgedAt: row.acknowledged_at,
      assignmentCompletedAt: row.assignment_completed_at,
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
      nextCursor:
        rows.length > pageSize ? page[page.length - 1].assignment_id : null,
    };
  });
}
