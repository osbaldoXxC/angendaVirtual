import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { civilDate } from "./civil-temporal.js";
import {
  explicitDate,
  explicitDatePattern,
  queryDayPattern,
  shiftCivilDay,
} from "./nlu-explicit-date.js";
import { relativeDayOffset } from "../../../packages/shared/src/relative-day.js";

export const ownQueryCandidate = z.strictObject({
  intent: z.literal("QUERY_EVENTS"),
  dateText: z.string().min(1).max(40),
  throughText: z.string().min(1).max(40).optional(),
  titleText: z
    .string()
    .min(1)
    .max(256)
    .refine((value) => value.length <= 256 && !/\p{Cs}/u.test(value))
    .optional(),
  priorityText: z
    .string()
    .regex(/^(?:baja|normal|alta|urgente)$/iu)
    .optional(),
});
const control = z.strictObject({
  timeZone: z.string().min(1).max(100),
  visibility: z.enum(["PRIVATE", "SHARED"]).optional(),
});
// Only whole-day questions about the authenticated user's own agenda.
const query =
  /^¿?\s*(?:por\s+favor\s*,?\s*)?(?:qu[eé]\s+(?:tengo(?:\s+(?:en\s+mi\s+agenda|agendado|programado))?|citas\s+tengo|hay\s+en\s+mi\s+agenda)|qu[eé]\s+traigo\s+(?:agendado|programado)|tengo\s+citas|dime\s+qu[eé]\s+citas\s+tengo|cu[aá]les\s+son\s+mis\s+citas|c[oó]mo\s+(?:est[aá]\s+mi\s+agenda|tengo\s+la\s+agenda)|(?:mu[eé]strame|consulta|ens[eé][ñn]ame|ver|quiero\s+ver)\s+(?:mi\s+agenda|mis\s+citas))/u
    .source;
const day = String.raw`(${queryDayPattern}|${explicitDatePattern})`;
const literal = String.raw`(?:con\s+el\s+t[ií]tulo|tituladas)\s+(?:"([^"«»“”;\r\n]+)"|«([^"«»“”;\r\n]+)»|“([^"«»“”;\r\n]+)”)`;
const filters = String.raw`(?:\s+${literal})?(?:\s+con\s+prioridad\s+(baja|normal|alta|urgente))?\s*[?.!]?$`;
const grammar = new RegExp(
  query + String.raw`(?:\s+(?:de|del|el|para(?:\s+el)?))?\s+${day}` + filters,
  "iu",
);
const titleFirst = new RegExp(
  String.raw`^¿?\s*(?:(?:busca|consulta)\s+mis|tengo)\s+citas\s+${literal}\s+(?:el\s+(?=[0-9]))?${day}\s*[?.!]?$`,
  "iu",
);
const priorities = {
  baja: "LOW",
  normal: "NORMAL",
  alta: "HIGH",
  urgente: "URGENT",
} as const;
const ranges = [
  [/entre\s+(?:el\s+)?/u, /\s+y\s+(?:el\s+)?/u],
  [/desde\s+(?:el\s+)?/u, /\s+hasta\s+(?:el\s+)?/u],
  [/del\s+/u, /\s+al\s+/u],
  [/de\s+/u, /\s+a\s+/u],
].map(
  ([start, connector]) =>
    new RegExp(
      query +
        String.raw`\s+${start.source}${day}${connector.source}${day}` +
        filters,
      "iu",
    ),
);

function parseQuery(text: string) {
  const first = titleFirst.exec(text);
  if (first)
    return {
      dateText: first[4],
      throughText: undefined,
      titleText: first[1] ?? first[2] ?? first[3],
      priorityText: undefined,
    };
  const one = grammar.exec(text);
  const match =
    one ?? ranges.map((pattern) => pattern.exec(text)).find(Boolean);
  if (!match) return null;
  const [straight, angle, curly, priorityText] = match.slice(one ? 2 : 3);
  return {
    dateText: match[1],
    throughText: one ? undefined : match[2],
    titleText: straight ?? angle ?? curly,
    priorityText,
  };
}

function resolveDay(literal: string, today: string) {
  if (/^\d/.test(literal)) return explicitDate(literal);
  const offset = relativeDayOffset(literal);
  return offset === null ? null : shiftCivilDay(today, offset);
}
const unavailable = { status: "unavailable" } as const;
const invalid = { status: "invalid" } as const;
type Timed = { title: string; starts_at: Date; ends_at: Date | null };
type Civil = {
  title: string;
  temporal_type: "ALL_DAY" | "DATE_ONLY";
  start_date: string;
  end_date: string | null;
};

/** Authenticated own-calendar read; recurrence projections are not included. */
export async function readOwnedDay(
  db: PrismaClient,
  token: unknown,
  scope: { actorId: string; sessionId: string; ownerId: string },
  text: string,
  prediction: unknown,
  controls: unknown,
  clock: () => Date,
  referenceMs?: number,
) {
  const parsed = ownQueryCandidate.safeParse(prediction),
    settings = control.safeParse(controls);
  if (
    typeof text !== "string" ||
    text.length > 1024 ||
    !parsed.success ||
    !settings.success ||
    !scope ||
    typeof scope.actorId !== "string" ||
    typeof scope.sessionId !== "string" ||
    scope.actorId !== scope.ownerId
  )
    return invalid;
  if (/[\r\n\u0000]/.test(text) || Array.from(text).length > 512)
    return invalid;
  const match = parseQuery(text.trim());
  if (
    !match ||
    match.dateText !== parsed.data.dateText ||
    match.throughText !== parsed.data.throughText ||
    match.titleText !== parsed.data.titleText ||
    match.priorityText !== parsed.data.priorityText ||
    (match.titleText !== undefined &&
      match.titleText.trim() !== match.titleText)
  )
    return invalid;
  const title = match.titleText ?? null;
  const priority = match.priorityText
    ? priorities[match.priorityText.toLowerCase() as keyof typeof priorities]
    : null;
  const zone = settings.data.timeZone;
  let today: string;
  try {
    if (!/^(?:UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+.-]+)+)$/.test(zone))
      return invalid;
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = formatter.formatToParts(referenceMs ?? clock());
    const get = (type: string) =>
      parts.find((part) => part.type === type)?.value;
    today = `${get("year")}-${get("month")}-${get("day")}`;
    if (!civilDate.safeParse(today).success) return invalid;
  } catch {
    return invalid;
  }
  const date = resolveDay(match.dateText, today);
  const through = match.throughText
    ? resolveDay(match.throughText, today)
    : date;
  if (!date || !through || through < date) return invalid;
  try {
    return await db.$transaction(async (tx) => {
      const actor = await authenticateAccessToken(tx, token, clock);
      if (
        !actor ||
        actor.userId !== scope.actorId ||
        actor.sessionId !== scope.sessionId
      )
        return unavailable;
      const calendar = await tx.calendar.findUnique({
        where: { ownerId: actor.userId },
        select: { id: true },
      });
      if (!calendar) return unavailable;
      // PostgreSQL converts each local midnight independently, preserving DST transitions.
      const timed = await tx.$queryRaw<Timed[]>`
        SELECT title, starts_at, ends_at FROM timed_appointments
        WHERE owner_id=${actor.userId}::uuid AND calendar_id=${calendar.id}::uuid
          AND deleted_at IS NULL AND cancelled_at IS NULL
          AND (${title}::text IS NULL OR title=${title}::text)
          AND (${priority}::text IS NULL OR priority::text=${priority}::text)
          AND starts_at < ((${through}::date + 1)::timestamp AT TIME ZONE ${zone})
          AND (ends_at > (${date}::date::timestamp AT TIME ZONE ${zone}) OR starts_at >= (${date}::date::timestamp AT TIME ZONE ${zone}))
        ORDER BY starts_at, id LIMIT 51`;
      const civil = await tx.$queryRaw<Civil[]>`
        SELECT title, temporal_type, to_char(start_date,'YYYY-MM-DD') AS start_date,
          to_char(end_date,'YYYY-MM-DD') AS end_date FROM civil_appointments
        WHERE owner_id=${actor.userId}::uuid AND calendar_id=${calendar.id}::uuid
          AND deleted_at IS NULL AND cancelled_at IS NULL AND start_date <= ${through}::date
          AND (${title}::text IS NULL OR title=${title}::text)
          AND (${priority}::text IS NULL OR priority::text=${priority}::text)
          AND ((temporal_type='DATE_ONLY' AND start_date>=${date}::date)
            OR (temporal_type='ALL_DAY' AND end_date>${date}::date))
        ORDER BY start_date, id LIMIT 51`;
      const current = await authenticateAccessToken(tx, token, clock);
      if (
        !current ||
        current.userId !== actor.userId ||
        current.sessionId !== actor.sessionId
      )
        return unavailable;
      const items = [
        ...timed.map((row) => ({
          kind: "TIMED" as const,
          title: row.title,
          startsAt: row.starts_at.toISOString(),
          ...(row.ends_at ? { endsAt: row.ends_at.toISOString() } : {}),
        })),
        ...civil.map((row) => ({
          kind: row.temporal_type,
          title: row.title,
          startDate: row.start_date,
          ...(row.end_date ? { endDate: row.end_date } : {}),
        })),
      ].slice(0, 50);
      if (title !== null && items.some((row) => row.title !== title))
        return unavailable;
      return {
        status: "ok" as const,
        date,
        ...(match.throughText ? { throughDate: through } : {}),
        ...(title !== null ? { titleText: title } : {}),
        ...(priority ? { priority } : {}),
        timeZone: zone,
        items,
        partial: true,
      };
    });
  } catch {
    return unavailable;
  }
}
