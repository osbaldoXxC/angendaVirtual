import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { withExperimentalJournalGuard, type ExperimentalJournalOptions } from "./durable-experimental-closure.js";
const uuid = z.uuid();
const input = z.strictObject({ offsetsMinutes: z.array(z.int().min(1).max(525600)).max(20).refine(v => new Set(v).size === v.length) });
type Deps = { prisma: PrismaClient; journal?: ExperimentalJournalOptions; clock: () => Date; isWriteProtected: (tx: Prisma.TransactionClient) => Promise<boolean> };
// Drafts never authorize or schedule notifications.
export function createReminderDraftService({ prisma, journal, clock, isWriteProtected }: Deps) {
  async function operate(token: unknown, calendarId: string, eventId: string, body?: unknown, revision?: number) {
    const parsed = body === undefined ? null : input.safeParse(body);
    if (!uuid.safeParse(calendarId).success || !uuid.safeParse(eventId).success || (parsed && !parsed.success) || (parsed && (!Number.isSafeInteger(revision) || !revision || revision < 1))) return { status: "invalid" } as const;
    if (!journal || journal.prisma !== prisma) return { status: "write-unavailable" } as const;
    const result = await withExperimentalJournalGuard({ ...journal, work: async tx => {
      const session = await authenticateAccessToken(tx, token, clock);
      if (!session) return { status: "unauthorized" } as const;
      const [calendar] = await tx.$queryRaw<Array<{id: string}>>`SELECT id FROM calendars WHERE id = ${calendarId}::uuid AND owner_id = ${session.userId}::uuid FOR UPDATE`;
      if (!calendar) return { status: "not-found" } as const;
      const [event] = await tx.$queryRaw<Array<{revision: number; time_kind: string}>>`SELECT revision, time_kind::text FROM events WHERE id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL AND completed_at IS NULL FOR UPDATE`;
      if (!event) return { status: "not-found" } as const;
      if (event.time_kind !== "TIMED") return { status: "unsupported-time" } as const;
      if (parsed?.success) {
        if (event.revision !== revision) return { status: "stale-revision" } as const;
        if (!(await isWriteProtected(tx))) return { status: "write-unavailable" } as const;
        if (!(await authenticateAccessToken(tx, token, clock))) return { status: "unauthorized" } as const;
        await tx.$executeRaw`INSERT INTO reminder_drafts (event_id, calendar_id, event_revision, offsets_minutes) VALUES (${eventId}::uuid, ${calendarId}::uuid, ${event.revision}, ${parsed.data.offsetsMinutes}::int[]) ON CONFLICT (event_id) DO UPDATE SET event_revision = EXCLUDED.event_revision, offsets_minutes = EXCLUDED.offsets_minutes`;
      }
      const [draft] = await tx.$queryRaw<Array<{eventRevision: number; offsetsMinutes: number[]}>>`SELECT event_revision AS "eventRevision", offsets_minutes AS "offsetsMinutes" FROM reminder_drafts WHERE event_id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid`;
      if (!(await authenticateAccessToken(tx, token, clock))) throw new Error("session changed");
      return { status: "ok", draft: draft ?? null, currentRevision: event.revision } as const;
    }});
    return result.status === "ok" ? result.value : { status: "write-unavailable" } as const;
  }
  return { read: (token: unknown, calendarId: string, eventId: string) => operate(token, calendarId, eventId), save: (token: unknown, calendarId: string, eventId: string, body: unknown, revision: number) => operate(token, calendarId, eventId, body === undefined ? null : body, revision) };
}

