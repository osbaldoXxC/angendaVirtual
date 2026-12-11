import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { withExperimentalJournalGuard, type ExperimentalJournalOptions } from "./durable-experimental-closure.js";

const uuid = z.uuid();
const bodySchema = z.strictObject({ body: z.string().refine(s => s.trim().length > 0 && !s.includes("\0")) });
type Deps = { prisma: PrismaClient; journal?: ExperimentalJournalOptions; clock: () => Date; isWriteProtected: (tx: Prisma.TransactionClient) => Promise<boolean> };
type Mode = "list" | "create" | "edit" | "delete";

export function createEventCommentsService({ prisma, journal, clock, isWriteProtected }: Deps) {
  async function execute(token: unknown, calendarId: string, eventId: string, mode: Mode, commentId?: string, body?: unknown, revision?: number, page = 1) {
    const parsed = mode === "create" || mode === "edit" ? bodySchema.safeParse(body) : null;
    if (!uuid.safeParse(calendarId).success || !uuid.safeParse(eventId).success || ((mode === "edit" || mode === "delete") && (!uuid.safeParse(commentId).success || !Number.isSafeInteger(revision) || !revision || revision < 1)) || (parsed && !parsed.success) || !Number.isSafeInteger(page) || page < 1 || page > 21474836) return { status: "invalid" } as const;
    if (!journal || journal.prisma !== prisma) return { status: "unavailable" } as const;
    const guarded = await withExperimentalJournalGuard({ ...journal, work: async tx => {
      const session = await authenticateAccessToken(tx, token, clock);
      if (!session) return { status: "unauthorized" } as const;
      const [calendar] = await tx.$queryRaw<Array<{owner_id:string}>>`SELECT owner_id FROM calendars WHERE id = ${calendarId}::uuid FOR UPDATE`;
      if (!calendar) return { status: "not-found" } as const;
      let link: { id: string; revision: number } | null = null;
      if (calendar.owner_id !== session.userId) {
        const [active] = await tx.$queryRaw<Array<{id:string; revision:number}>>`SELECT id, revision FROM owner_assistant_links WHERE owner_id = ${calendar.owner_id}::uuid AND assistant_id = ${session.userId}::uuid AND status = 'ACTIVE' FOR SHARE`;
        if (!active) return { status: "not-found" } as const;
        link = active;
      }
      const [event] = await tx.$queryRaw<Array<{revision:number; visibility:string}>>`SELECT revision, visibility::text FROM events WHERE id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL AND completed_at IS NULL FOR UPDATE`;
      if (!event || (link && event.visibility !== "SHARED")) return { status: "not-found" } as const;
      const granted = async (eventRevision: number) => {
        if (!link) return true;
        const [row] = await tx.$queryRaw<Array<{allowed:boolean}>>`SELECT EXISTS(SELECT 1 FROM event_history_access WHERE event_id = ${eventId}::uuid AND event_revision = ${eventRevision} AND link_id = ${link.id}::uuid AND link_revision = ${link.revision} AND revoked_at_event_revision IS NULL) AS allowed`;
        return row?.allowed === true;
      };
      if (!(await granted(event.revision))) return { status: "not-found" } as const;
      if (mode === "list") {
        const rows = await tx.$queryRaw<Array<{id:string;authorId:string;body:string;revision:number;createdAt:Date;creationEventRevision:number;bodyEventRevision:number}>>`SELECT id, author_id AS "authorId", body, revision, created_at AS "createdAt", creation_event_revision AS "creationEventRevision", body_event_revision AS "bodyEventRevision" FROM event_comments WHERE event_id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid AND deleted_at IS NULL AND (${link?.id ?? null}::uuid IS NULL OR (EXISTS (SELECT 1 FROM event_history_access a WHERE a.event_id = event_comments.event_id AND a.event_revision = event_comments.creation_event_revision AND a.link_id = ${link?.id ?? null}::uuid AND a.link_revision = ${link?.revision ?? null} AND a.revoked_at_event_revision IS NULL) AND EXISTS (SELECT 1 FROM event_history_access a WHERE a.event_id = event_comments.event_id AND a.event_revision = event_comments.body_event_revision AND a.link_id = ${link?.id ?? null}::uuid AND a.link_revision = ${link?.revision ?? null} AND a.revoked_at_event_revision IS NULL))) ORDER BY created_at, id LIMIT 100 OFFSET ${(page - 1) * 100}`;
        if (!(await authenticateAccessToken(tx, token, clock))) return { status: "unauthorized" } as const;
        return { status: "ok", comments: rows.map(({id, authorId, body, revision, createdAt}) => ({id, authorId, isAuthor: authorId === session.userId, body, revision, createdAt})) } as const;
      }
      let current: {id:string; revision:number; body:string; creation_event_revision:number; body_event_revision:number} | undefined;
      if (mode === "edit" || mode === "delete") {
        [current] = await tx.$queryRaw<Array<{id:string; revision:number; body:string; creation_event_revision:number; body_event_revision:number}>>`SELECT id, revision, body, creation_event_revision, body_event_revision FROM event_comments WHERE id = ${commentId}::uuid AND event_id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid AND author_id = ${session.userId}::uuid AND deleted_at IS NULL FOR UPDATE`;
        if (!current || !(await granted(current.creation_event_revision)) || !(await granted(current.body_event_revision))) return { status: "not-found" } as const;
        if (current.revision !== revision) return { status: "stale" } as const;
      }
      if (!(await isWriteProtected(tx))) return { status: "unavailable" } as const;
      if (!(await authenticateAccessToken(tx, token, clock))) return { status: "unauthorized" } as const;
      const now = clock();
      const id = current?.id ?? randomUUID();
      if (mode === "create" && parsed?.success) {
        await tx.$executeRaw`INSERT INTO event_comments (id, event_id, calendar_id, author_id, creation_event_revision, body_event_revision, body, created_at) VALUES (${id}::uuid, ${eventId}::uuid, ${calendarId}::uuid, ${session.userId}::uuid, ${event.revision}, ${event.revision}, ${parsed.data.body}, ${now})`;
      } else if (current) {
        await tx.$executeRaw`INSERT INTO event_comment_revisions (comment_id, revision, body, changed_at, operation) VALUES (${id}::uuid, ${current.revision}, ${current.body}, ${now}, ${mode === "edit" ? "EDITED" : "DELETED"})`;
        if (mode === "edit" && parsed?.success) await tx.$executeRaw`UPDATE event_comments SET body = ${parsed.data.body}, body_event_revision = ${event.revision}, revision = revision + 1 WHERE id = ${id}::uuid`;
        if (mode === "delete") await tx.$executeRaw`UPDATE event_comments SET deleted_at = ${now}, revision = revision + 1 WHERE id = ${id}::uuid`;
      }
      if (!(await authenticateAccessToken(tx, token, clock))) throw new Error("session changed");
      return { status: "ok", commentId: id, revision: (current?.revision ?? 0) + 1 } as const;
    }});
    return guarded.status === "ok" ? guarded.value : { status: "unavailable" } as const;
  }
  return { execute };
}

