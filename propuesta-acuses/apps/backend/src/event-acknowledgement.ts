import { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  withExperimentalJournalGuard,
  type ExperimentalJournalOptions,
} from "./durable-experimental-closure.js";
import { authenticateAccessToken } from "./session-tokens.js";

const inputSchema = z.strictObject({
  eventId: z.uuid(),
  assignmentId: z.uuid(),
  revision: z.int32().positive(),
});
class SessionExpired extends Error {}

type Dependencies = {
  prisma: PrismaClient;
  journal?: ExperimentalJournalOptions;
  clock: () => Date;
  isWriteProtected: (tx: Prisma.TransactionClient) => Promise<boolean>;
};

/** The authenticated assignee acknowledges only their current assignment and revision. */
export function createAcknowledgementService({ prisma, journal, clock, isWriteProtected }: Dependencies) {
  return {
    async getOwn(accessToken: unknown, calendarId: string, eventId: string) {
      if (!z.uuid().safeParse(calendarId).success || !z.uuid().safeParse(eventId).success)
        return { status: "invalid" } as const;
      if (!journal || journal.prisma !== prisma) throw new Error("Journal authority unavailable");
      const result = await withExperimentalJournalGuard({
        ...journal,
        work: async (tx) => {
          const session = await authenticateAccessToken(tx, accessToken, clock);
          if (!session) return { status: "unauthorized" } as const;
          const [calendar] = await tx.$queryRaw<Array<{ owner_id: string }>>`
            SELECT owner_id FROM calendars WHERE id = ${calendarId}::uuid
              AND (owner_id = ${session.userId}::uuid OR EXISTS (
                SELECT 1 FROM owner_assistant_links WHERE owner_id = calendars.owner_id
                  AND assistant_id = ${session.userId}::uuid AND status = 'ACTIVE')) FOR UPDATE`;
          if (!calendar) return { status: "not-found" } as const;
          let linkEpoch: { id: string; revision: number } | null = null;
          if (calendar.owner_id !== session.userId) {
            const [link] = await tx.$queryRaw<Array<{ id: string; revision: number }>>`
              SELECT id, revision FROM owner_assistant_links WHERE owner_id = ${calendar.owner_id}::uuid
                AND assistant_id = ${session.userId}::uuid AND status = 'ACTIVE' FOR SHARE`;
            if (!link) return { status: "not-found" } as const;
            linkEpoch = link;
          }
          const now = clock();
          const [event] = await tx.$queryRaw<Array<{ revision: number; visibility: string; deleted_at: Date | null; cancelled_at: Date | null; completed_at: Date | null; past: boolean }>>`
            SELECT revision, visibility, deleted_at, cancelled_at, completed_at,
              CASE WHEN time_kind = 'TIMED' AND ends_at IS NOT NULL THEN ends_at <= ${now}::timestamptz
                WHEN time_kind = 'ALL_DAY' AND civil_end_exclusive IS NOT NULL
                  THEN (${now}::timestamptz AT TIME ZONE time_zone)::date >= civil_end_exclusive
                ELSE (${now}::timestamptz AT TIME ZONE time_zone)::date > civil_date END AS past
            FROM events WHERE id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid FOR SHARE`;
          if (!event || event.deleted_at || (event.visibility !== "SHARED" && calendar.owner_id !== session.userId))
            return { status: "not-found" } as const;
          const [assignment] = await tx.$queryRaw<Array<{ id: string; acknowledged_at: Date | null }>>`
            SELECT a.id, ack.acknowledged_at FROM event_assignments a
            LEFT JOIN event_acknowledgements ack ON ack.assignment_id = a.id AND ack.revision = ${event.revision}
            WHERE a.event_id = ${eventId}::uuid AND a.calendar_id = ${calendarId}::uuid
              AND a.assignee_id = ${session.userId}::uuid AND a.removed_at IS NULL
              AND (${linkEpoch === null}::boolean OR (a.assignee_link_id = ${linkEpoch?.id ?? null}::uuid
                AND a.assignee_link_revision = ${linkEpoch?.revision ?? null}::integer))
            FOR SHARE OF a`;
          if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" } as const;
          return { status: "ok", revision: event.revision,
            assignment: assignment ? { id: assignment.id, acknowledgedAt: assignment.acknowledged_at,
              canAcknowledge: !event.cancelled_at && !event.completed_at && !event.past } : null } as const;
        },
      });
      if (result.status !== "ok") throw new Error("Journal unavailable");
      return result.value;
    },
    async acknowledge(accessToken: unknown, calendarId: string, input: unknown) {
      const parsed = inputSchema.safeParse(input);
      if (!z.uuid().safeParse(calendarId).success || !parsed.success)
        return { status: "invalid" } as const;
      if (!journal || journal.prisma !== prisma) throw new Error("Journal authority unavailable");
      let workError: unknown;
      let failed = false;
      const result = await withExperimentalJournalGuard({
        ...journal,
        work: async (tx) => {
          try {
            const session = await authenticateAccessToken(tx, accessToken, clock);
            if (!session) return { status: "unauthorized" } as const;
            // Match the calendar -> link -> event lock order used by agenda mutations.
            const [calendar] = await tx.$queryRaw<Array<{ owner_id: string }>>`
              SELECT owner_id FROM calendars WHERE id = ${calendarId}::uuid
                AND (owner_id = ${session.userId}::uuid OR EXISTS (
                  SELECT 1 FROM owner_assistant_links WHERE owner_id = calendars.owner_id
                    AND assistant_id = ${session.userId}::uuid AND status = 'ACTIVE'))
              FOR UPDATE`;
            if (!calendar) return { status: "not-found" } as const;
            let linkEpoch: { id: string; revision: number } | null = null;
            if (calendar.owner_id !== session.userId) {
              const [link] = await tx.$queryRaw<Array<{ id: string; revision: number }>>`
                SELECT id, revision FROM owner_assistant_links WHERE owner_id = ${calendar.owner_id}::uuid
                  AND assistant_id = ${session.userId}::uuid AND status = 'ACTIVE' FOR SHARE`;
              if (!link) return { status: "not-found" } as const;
              linkEpoch = link;
            }
            const { eventId, assignmentId, revision } = parsed.data;
            const [event] = await tx.$queryRaw<Array<{ revision: number; visibility: string; deleted_at: Date | null; cancelled_at: Date | null; completed_at: Date | null; past: boolean }>>`
              SELECT revision, visibility, deleted_at, cancelled_at, completed_at,
                CASE WHEN time_kind = 'TIMED' AND ends_at IS NOT NULL THEN ends_at <= ${clock()}::timestamptz
                  WHEN time_kind = 'ALL_DAY' AND civil_end_exclusive IS NOT NULL
                    THEN (${clock()}::timestamptz AT TIME ZONE time_zone)::date >= civil_end_exclusive
                  ELSE (${clock()}::timestamptz AT TIME ZONE time_zone)::date > civil_date END AS past
              FROM events WHERE id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid FOR UPDATE`;
            if (!event || (event.visibility !== "SHARED" && calendar.owner_id !== session.userId))
              return { status: "not-found" } as const;
            const [assignment] = await tx.$queryRaw<Array<{ id: string }>>`
              SELECT id FROM event_assignments WHERE id = ${assignmentId}::uuid
                AND event_id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid
                AND assignee_id = ${session.userId}::uuid AND removed_at IS NULL
                AND (${linkEpoch === null}::boolean OR (assignee_link_id = ${linkEpoch?.id ?? null}::uuid
                  AND assignee_link_revision = ${linkEpoch?.revision ?? null}::integer)) FOR UPDATE`;
            if (!assignment) return { status: "not-found" } as const;
            if (event.revision !== revision) return { status: "stale-revision" } as const;
            // Effects on terminal/past events remain undecided; do not infer a transition.
            if (event.deleted_at || event.cancelled_at || event.completed_at || event.past)
              return { status: "invalid-state" } as const;
            const [existing] = await tx.$queryRaw<Array<{ acknowledged_at: Date }>>`
              SELECT acknowledged_at FROM event_acknowledgements
              WHERE assignment_id = ${assignmentId}::uuid AND revision = ${revision}`;
            if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" } as const;
            if (existing) return { status: "ok", acknowledgedAt: existing.acknowledged_at } as const;
            if (!(await isWriteProtected(tx))) return { status: "write-unavailable" } as const;
            if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" } as const;
            const acknowledgedAt = clock();
            await tx.$executeRaw`
              INSERT INTO event_acknowledgements (assignment_id, revision, acknowledged_at)
              VALUES (${assignmentId}::uuid, ${revision}, ${acknowledgedAt})`;
            if (!(await authenticateAccessToken(tx, accessToken, clock))) throw new SessionExpired();
            return { status: "ok", acknowledgedAt } as const;
          } catch (error) {
            failed = true;
            workError = error;
            throw error;
          }
        },
      });
      if (failed) {
        if (workError instanceof SessionExpired) return { status: "unauthorized" } as const;
        throw workError;
      }
      if (result.status !== "ok") throw new Error("Journal unavailable");
      return result.value;
    },
  };
}
