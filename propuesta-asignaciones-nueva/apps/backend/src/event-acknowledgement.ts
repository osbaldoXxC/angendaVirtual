import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { authenticateAccessToken } from "./session-tokens.js";

const input = z.strictObject({ calendarId: z.uuid(), eventId: z.uuid(), assignmentId: z.uuid(), revision: z.int32().positive() });

/** Runs only within the caller's guarded database transaction. Thrown errors must roll it back. */
export async function acknowledgeAssignment(
  tx: Prisma.TransactionClient,
  accessToken: unknown,
  raw: unknown,
  clock: () => Date,
  isWriteProtected: (tx: Prisma.TransactionClient) => Promise<boolean>,
) {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { status: "invalid" } as const;
  const { calendarId, eventId, assignmentId, revision } = parsed.data;
  const session = await authenticateAccessToken(tx, accessToken, clock);
  if (!session) return { status: "unauthorized" } as const;

  // Every cooperating writer must acquire the calendar before the link and event.
  const [calendar] = await tx.$queryRaw<Array<{ owner_id: string }>>`
    SELECT owner_id FROM calendars WHERE id = ${calendarId}::uuid FOR UPDATE`;
  if (!calendar) return { status: "not-found" } as const;
  let epoch: { id: string; revision: number } | undefined;
  if (calendar.owner_id !== session.userId) {
    [epoch] = await tx.$queryRaw<Array<{ id: string; revision: number }>>`
      SELECT id, revision FROM owner_assistant_links
      WHERE owner_id = ${calendar.owner_id}::uuid AND assistant_id = ${session.userId}::uuid
        AND status = 'ACTIVE' FOR SHARE`;
    if (!epoch) return { status: "not-found" } as const;
  }
  const now = clock();
  const [event] = await tx.$queryRaw<Array<{ revision: number; visibility: string; deleted_at: Date | null; cancelled_at: Date | null; completed_at: Date | null; past: boolean }>>`
    SELECT revision, visibility, deleted_at, cancelled_at, completed_at,
      CASE WHEN time_kind = 'TIMED' AND ends_at IS NOT NULL THEN ends_at <= ${now}::timestamptz
           WHEN time_kind = 'ALL_DAY' AND civil_end_exclusive IS NOT NULL
             THEN (${now}::timestamptz AT TIME ZONE time_zone)::date >= civil_end_exclusive
           ELSE (${now}::timestamptz AT TIME ZONE time_zone)::date > civil_date END AS past
    FROM events WHERE id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid FOR UPDATE`;
  if (!event || (epoch && event.visibility !== "SHARED")) return { status: "not-found" } as const;
  const [assignment] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM event_assignments WHERE id = ${assignmentId}::uuid AND event_id = ${eventId}::uuid
      AND calendar_id = ${calendarId}::uuid AND assignee_id = ${session.userId}::uuid AND removed_at IS NULL
      AND (${!epoch}::boolean OR (assignee_link_id = ${epoch?.id ?? null}::uuid
        AND assignee_link_revision = ${epoch?.revision ?? null}::integer)) FOR UPDATE`;
  if (!assignment) return { status: "not-found" } as const;
  if (event.revision !== revision) return { status: "stale-revision" } as const;
  if (event.deleted_at || event.cancelled_at || event.completed_at || event.past)
    return { status: "invalid-state" } as const;
  if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" } as const;
  const [existing] = await tx.$queryRaw<Array<{ acknowledged_at: Date }>>`
    SELECT acknowledged_at FROM event_acknowledgements WHERE assignment_id = ${assignmentId}::uuid AND revision = ${revision}`;
  if (existing) return { status: "ok", acknowledgedAt: existing.acknowledged_at } as const;
  if (!(await isWriteProtected(tx))) return { status: "write-unavailable" } as const;
  if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" } as const;
  const acknowledgedAt = clock();
  await tx.$executeRaw`
    INSERT INTO event_acknowledgements (assignment_id, revision, actor_id, acknowledged_at)
    VALUES (${assignmentId}::uuid, ${revision}, ${session.userId}::uuid, ${acknowledgedAt})`;
  // Throw, never return, after a write if the authority expired: the transaction must abort.
  if (!(await authenticateAccessToken(tx, accessToken, clock))) throw new AcknowledgementSessionExpired();
  return { status: "ok", acknowledgedAt } as const;
}

export class AcknowledgementSessionExpired extends Error {}

/** Authorizes a fresh read without exposing other assignees or accepting a cached 304. */
export async function readOwnAssignment(tx: Prisma.TransactionClient, accessToken: unknown, calendarId: string, eventId: string, clock: () => Date) {
  if (!z.uuid().safeParse(calendarId).success || !z.uuid().safeParse(eventId).success) return { status: "invalid" } as const;
  const session = await authenticateAccessToken(tx, accessToken, clock);
  if (!session) return { status: "unauthorized" } as const;
  const [calendar] = await tx.$queryRaw<Array<{ owner_id: string }>>`
    SELECT owner_id FROM calendars WHERE id = ${calendarId}::uuid FOR UPDATE`;
  if (!calendar) return { status: "not-found" } as const;
  let epoch: { id: string; revision: number } | undefined;
  if (calendar.owner_id !== session.userId) {
    [epoch] = await tx.$queryRaw<Array<{ id: string; revision: number }>>`
      SELECT id, revision FROM owner_assistant_links WHERE owner_id = ${calendar.owner_id}::uuid
        AND assistant_id = ${session.userId}::uuid AND status = 'ACTIVE' FOR SHARE`;
    if (!epoch) return { status: "not-found" } as const;
  }
  const now = clock();
  const [event] = await tx.$queryRaw<Array<{ revision: number; visibility: string; deleted_at: Date | null; cancelled_at: Date | null; completed_at: Date | null; past: boolean }>>`
    SELECT revision, visibility, deleted_at, cancelled_at, completed_at,
      CASE WHEN time_kind = 'TIMED' AND ends_at IS NOT NULL THEN ends_at <= ${now}::timestamptz
        WHEN time_kind = 'ALL_DAY' AND civil_end_exclusive IS NOT NULL THEN (${now}::timestamptz AT TIME ZONE time_zone)::date >= civil_end_exclusive
        ELSE (${now}::timestamptz AT TIME ZONE time_zone)::date > civil_date END AS past
    FROM events WHERE id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid FOR SHARE`;
  if (!event || event.deleted_at || (epoch && event.visibility !== "SHARED")) return { status: "not-found" } as const;
  const [item] = await tx.$queryRaw<Array<{ id: string; acknowledged_at: Date | null }>>`
    SELECT a.id, ack.acknowledged_at FROM event_assignments a
    LEFT JOIN event_acknowledgements ack ON ack.assignment_id = a.id AND ack.revision = ${event.revision}
    WHERE a.event_id = ${eventId}::uuid AND a.calendar_id = ${calendarId}::uuid
      AND a.assignee_id = ${session.userId}::uuid AND a.removed_at IS NULL
      AND (${!epoch}::boolean OR (a.assignee_link_id = ${epoch?.id ?? null}::uuid AND a.assignee_link_revision = ${epoch?.revision ?? null}::integer)) FOR SHARE OF a`;
  if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" } as const;
  return { status: "ok", revision: event.revision, assignment: item ? { id: item.id,
    acknowledgedAt: item.acknowledged_at, canAcknowledge: !event.cancelled_at && !event.completed_at && !event.past } : null } as const;
}
