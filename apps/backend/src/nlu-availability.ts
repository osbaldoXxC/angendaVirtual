import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import {
  explicitDate,
  explicitDatePattern,
  futureDayPattern,
  relativeDate,
} from "./nlu-explicit-date.js";

const predictionSchema = z.strictObject({
  intent: z.literal("CHECK_AVAILABILITY"),
  dateText: z.string(),
});
const controlSchema = z.strictObject({
  timeZone: z.string().min(1).max(100),
  visibility: z.enum(["PRIVATE", "SHARED"]).optional(),
});
const scopeSchema = z.strictObject({
  actorId: z.uuid(),
  ownerId: z.uuid(),
  sessionId: z.uuid(),
  linkRevision: z.number().int().nonnegative().nullable(),
});
const grammar = new RegExp(
  String.raw`^¿?\s*consulta\s+(?:la\s+)?disponibilidad\s+(?:(?:de|del|el|para(?:\s+el)?)\s+)?(${futureDayPattern}|${explicitDatePattern})\s*[.?!]?$`,
  "iu",
);
const invalid = { status: "invalid" } as const;
const unavailable = { status: "unavailable" } as const;
type Interval = { starts_at: Date; ends_at: Date };

/** Partial busy-only availability, restricted to an active delegated link. */
export async function readAvailability(
  db: PrismaClient,
  token: unknown,
  scope: {
    actorId: string;
    ownerId: string;
    sessionId: string;
    linkRevision: number | null;
  },
  text: string,
  prediction: unknown,
  controls: unknown,
  clock: () => Date,
  referenceMs: number,
) {
  const parsed = predictionSchema.safeParse(prediction),
    selected = controlSchema.safeParse(controls),
    authority = scopeSchema.safeParse(scope);
  if (
    typeof text !== "string" ||
    text.length > 1024 ||
    /[\r\n]/.test(text) ||
    !parsed.success ||
    !selected.success ||
    !authority.success ||
    !Number.isSafeInteger(referenceMs) ||
    !Number.isFinite(new Date(referenceMs).getTime())
  )
    return invalid;
  const match = grammar.exec(text.trim());
  if (!match || match[1] !== parsed.data.dateText) return invalid;
  const zone = selected.data.timeZone;
  try {
    if (!/^(?:UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+.-]+)+)$/.test(zone))
      return invalid;
    new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(
      new Date(referenceMs),
    );
  } catch {
    return invalid;
  }
  const day = /^\d/u.test(match[1])
    ? explicitDate(match[1])
    : relativeDate(match[1], zone, new Date(referenceMs));
  if (!day) return invalid;
  const { actorId, ownerId, sessionId, linkRevision } = authority.data;
  // The existing availability routes explicitly exclude own-calendar requests.
  if (actorId === ownerId || linkRevision === null) return unavailable;
  try {
    return await db.$transaction(
      async (tx) => {
        const actor = await authenticateAccessToken(tx, token, clock);
        if (!actor || actor.userId !== actorId || actor.sessionId !== sessionId)
          return unavailable;
        const currentLink = async () => {
          const [link] = await tx.$queryRaw<
            Array<{ status: string; revision: number }>
          >`
          SELECT status::text AS status, revision FROM owner_assistant_links
          WHERE owner_id=${ownerId}::uuid AND assistant_id=${actorId}::uuid FOR SHARE`;
          return link?.status === "ACTIVE" && link.revision === linkRevision;
        };
        if (!(await currentLink())) return unavailable;
        const rows = await tx.$queryRaw<Interval[]>`
        SELECT GREATEST(starts_at, (${day}::date::timestamp AT TIME ZONE ${zone})) AS starts_at,
          LEAST(ends_at, ((${day}::date + 1)::timestamp AT TIME ZONE ${zone})) AS ends_at
        FROM timed_appointments WHERE owner_id=${ownerId}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL
          AND ends_at IS NOT NULL AND starts_at < ((${day}::date + 1)::timestamp AT TIME ZONE ${zone})
          AND ends_at > (${day}::date::timestamp AT TIME ZONE ${zone})
        ORDER BY starts_at, id LIMIT 101 FOR SHARE`;
        const civil = await tx.$queryRaw<Array<{ busy: boolean }>>`
        SELECT TRUE AS busy FROM civil_appointments WHERE owner_id=${ownerId}::uuid
          AND deleted_at IS NULL AND cancelled_at IS NULL AND temporal_type='ALL_DAY' AND busy=TRUE
          AND start_date <= ${day}::date AND end_date > ${day}::date LIMIT 1 FOR SHARE`;
        const current = await authenticateAccessToken(tx, token, clock);
        if (
          !current ||
          current.userId !== actorId ||
          current.sessionId !== sessionId ||
          !(await currentLink())
        )
          return unavailable;
        const intervals: Array<{ startsAt: string; endsAt: string }> = [];
        for (const row of rows.slice(0, 100)) {
          const start = row.starts_at.toISOString(),
            end = row.ends_at.toISOString();
          if (start >= end) return unavailable;
          const last = intervals[intervals.length - 1];
          if (last && start <= last.endsAt) {
            if (end > last.endsAt) last.endsAt = end;
          } else intervals.push({ startsAt: start, endsAt: end });
        }
        return {
          status: "ok" as const,
          date: day,
          timeZone: zone,
          intervals,
          allDayBusy: civil.length > 0,
          partial: true as const,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    return unavailable;
  }
}
