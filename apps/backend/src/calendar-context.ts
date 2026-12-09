import type { PrismaClient } from "@prisma/client";
import {
  withExperimentalJournalGuard,
  type ExperimentalJournalOptions,
} from "./durable-experimental-closure.js";
import { authenticateAccessToken } from "./session-tokens.js";

type CalendarContext =
  | { kind: "personal"; calendarId: string }
  | {
      kind: "work";
      calendarId: string;
      linkId: string;
      linkRevision: number;
    };

type CalendarContextRow = {
  calendar_id: string;
  link_id: string | null;
  link_revision: number;
};

/** Lists the current contexts for an authenticated session. */
export async function listCalendarContexts(
  database: PrismaClient,
  accessToken: unknown,
  clock: () => Date = () => new Date(),
  journal?: ExperimentalJournalOptions,
): Promise<CalendarContext[] | null> {
  if (!journal || journal.prisma !== database)
    throw new Error("Journal authority unavailable");
  const result = await withExperimentalJournalGuard({
    ...journal,
    work: async (transaction) => {
      const session = await authenticateAccessToken(
        transaction,
        accessToken,
        clock,
      );
      if (!session) return null;

      const contexts = await transaction.$queryRaw<CalendarContextRow[]>`
      WITH active_links AS MATERIALIZED (
        SELECT id, owner_id, revision FROM owner_assistant_links
        WHERE assistant_id = ${session.userId}::uuid AND status = 'ACTIVE'
        FOR SHARE
      )
      SELECT calendar.id AS calendar_id, NULL::uuid AS link_id, 0 AS link_revision
      FROM calendars calendar
      WHERE calendar.owner_id = ${session.userId}::uuid
      UNION ALL
      SELECT calendar.id, link.id, link.revision
      FROM active_links link
      JOIN calendars calendar ON calendar.owner_id = link.owner_id
      ORDER BY link_id NULLS FIRST
    `;
      if (!(await authenticateAccessToken(transaction, accessToken, clock))) {
        return null;
      }
      return contexts.map<CalendarContext>(
        ({ calendar_id, link_id, link_revision }) =>
          link_id === null
            ? { kind: "personal", calendarId: calendar_id }
            : {
                kind: "work",
                calendarId: calendar_id,
                linkId: link_id,
                linkRevision: link_revision,
              },
      );
    },
  });
  if (result.status !== "ok") throw new Error("Journal authority unavailable");
  return result.value;
}
