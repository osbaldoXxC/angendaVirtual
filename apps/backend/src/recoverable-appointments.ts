import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const first = "00000000-0000-0000-0000-000000000000";
const retentionMs = 90 * 24 * 60 * 60_000;
const pageSize = 50;

/** Lists only the caller's currently eligible private TIMED appointments. */
export async function listRecoverableAppointments(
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
    // Serialize against the owner's restoration and agenda mutations.
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!calendar)
      return { status: "ok" as const, items: [], nextCursor: null };
    const now = clock(),
      cutoff = new Date(now.getTime() - retentionMs);
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        title: string;
        starts_at: Date;
        deleted_at: Date;
        version: number;
      }>
    >`
      SELECT a.id, a.title, a.starts_at, a.deleted_at, a.version FROM timed_appointments a
      WHERE a.owner_id = ${actor.userId}::uuid AND a.id > ${parsed.data}::uuid
        AND a.deleted_at > ${cutoff} AND a.deleted_at <= ${now}
        AND a.visibility = 'PRIVATE' AND a.starts_at > ${now}
        AND a.cancelled_at IS NULL AND a.completed_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM appointment_assignments x WHERE x.owner_id = a.owner_id
          AND x.appointment_id = a.id AND x.removed_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM appointment_change_requests r WHERE r.owner_id = a.owner_id
          AND r.appointment_id = a.id AND r.status = 'PENDING' AND r.expires_at > ${now})
        AND NOT EXISTS (
          SELECT 1 FROM timed_appointments b WHERE b.owner_id = a.owner_id AND b.id <> a.id
            AND b.deleted_at IS NULL AND b.cancelled_at IS NULL AND (
              (b.ends_at IS NULL AND a.ends_at IS NULL AND b.starts_at = a.starts_at) OR
              (b.ends_at IS NULL AND a.ends_at IS NOT NULL AND b.starts_at >= a.starts_at AND b.starts_at < a.ends_at) OR
              (b.ends_at IS NOT NULL AND a.ends_at IS NULL AND a.starts_at >= b.starts_at AND a.starts_at < b.ends_at) OR
              (b.ends_at IS NOT NULL AND a.ends_at IS NOT NULL AND b.starts_at < a.ends_at AND b.ends_at > a.starts_at)
            )
        )
      ORDER BY a.id LIMIT ${pageSize + 1} FOR SHARE OF a
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const checkedAt = clock();
    // A lock wait may cross the deadline; never return entries that have expired.
    const page = rows.slice(0, pageSize);
    const items = page
      .filter(
        (row) =>
          row.starts_at > checkedAt &&
          row.deleted_at <= checkedAt &&
          checkedAt.getTime() - row.deleted_at.getTime() < retentionMs,
      )
      .map((row) => ({
        id: row.id,
        title: row.title,
        startsAt: row.starts_at,
        deletedAt: row.deleted_at,
        restorableUntil: new Date(row.deleted_at.getTime() + retentionMs),
        version: row.version,
      }));
    return {
      status: "ok" as const,
      items,
      nextCursor: rows.length > pageSize ? page[page.length - 1].id : null,
    };
  });
}
