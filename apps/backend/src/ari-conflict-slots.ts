import type { PrismaClient } from "@prisma/client";
import type { AriTimeSnapshot } from "./ari-time-evidence.js";
import { authenticateAccessToken } from "./session-tokens.js";

/** A read-only hint for the current own-calendar proposal. The write checks conflicts again. */
export async function suggestAriSlots(
  db: PrismaClient,
  token: string,
  scope: {
    actorId: string;
    ownerId: string;
    sessionId: string;
    linkRevision: number | null;
  },
  proposal: AriTimeSnapshot,
  clock: () => Date,
): Promise<string[]> {
  if (scope.actorId !== scope.ownerId || scope.linkRevision !== null) return [];
  const original = new Date(proposal.start);
  const duration = proposal.duration ?? 0;
  try {
    return await db.$transaction(async (tx) => {
      const authorized = async () => {
        const actor = await authenticateAccessToken(tx, token, clock);
        return (
          actor?.userId === scope.ownerId && actor.sessionId === scope.sessionId
        );
      };
      if (!(await authorized())) return [];
      const rows = await tx.$queryRaw<Array<{ starts_at: Date }>>`
        WITH candidates AS (
          SELECT instant AS starts_at,
            instant + (${duration}::bigint * interval '1 millisecond') AS ends_at,
            timezone(${proposal.timeZone}, instant) AS local_start
          FROM generate_series(${original}::timestamptz + interval '30 minutes',
            ${original}::timestamptz + interval '48 hours', interval '30 minutes') AS instant
          WHERE instant > ${clock()}::timestamptz
        )
        SELECT c.starts_at FROM candidates c
        WHERE (
          c.local_start::date = ${proposal.date}::date OR
          c.local_start::time >= time '08:00' AND c.local_start::time < time '20:00'
        )
        AND timezone(${proposal.timeZone}, c.ends_at)::date = c.local_start::date
        AND NOT EXISTS (
          SELECT 1 FROM timed_appointments a
          WHERE a.owner_id = ${scope.ownerId}::uuid AND a.deleted_at IS NULL AND a.cancelled_at IS NULL
            AND (
              (a.ends_at IS NULL AND c.ends_at = c.starts_at AND a.starts_at = c.starts_at) OR
              (a.ends_at IS NULL AND c.ends_at > c.starts_at AND a.starts_at >= c.starts_at AND a.starts_at < c.ends_at) OR
              (a.ends_at IS NOT NULL AND c.ends_at = c.starts_at AND c.starts_at >= a.starts_at AND c.starts_at < a.ends_at) OR
              (a.ends_at IS NOT NULL AND c.ends_at > c.starts_at AND a.starts_at < c.ends_at AND a.ends_at > c.starts_at)
            )
        )
        AND NOT EXISTS (
          SELECT 1 FROM civil_appointments a
          WHERE a.owner_id = ${scope.ownerId}::uuid AND a.deleted_at IS NULL AND a.cancelled_at IS NULL
            AND a.temporal_type = 'ALL_DAY' AND a.busy = TRUE
            AND a.start_date <= c.local_start::date AND a.end_date > c.local_start::date
        )
        ORDER BY c.starts_at LIMIT 3
      `;
      if (!(await authorized())) return [];
      return rows.map((row) => row.starts_at.toISOString());
    });
  } catch {
    return [];
  }
}
