import type { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import { civilDate } from "./civil-temporal.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const common = {
  text: z.string().trim().min(1).max(256),
  maxEdits: z.number().int().min(0).max(2),
  cursor: uuid.optional(),
  categoryId: uuid.optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
};
const schema = z.discriminatedUnion("type", [
  z
    .strictObject({
      ...common,
      type: z.literal("TIMED"),
      assigneeId: uuid.optional(),
      rangeStart: z.iso.datetime({ offset: true }).optional(),
      rangeEnd: z.iso.datetime({ offset: true }).optional(),
    })
    .refine(
      (v) =>
        (v.rangeStart === undefined) === (v.rangeEnd === undefined) &&
        (!v.rangeStart ||
          !v.rangeEnd ||
          (Number.isFinite(Date.parse(v.rangeStart)) &&
            Number.isFinite(Date.parse(v.rangeEnd)) &&
            Date.parse(v.rangeStart) < Date.parse(v.rangeEnd))),
    ),
  z
    .strictObject({
      ...common,
      type: z.enum(["DATE_ONLY", "ALL_DAY"]),
      startDate: civilDate.optional(),
      endDate: civilDate.optional(),
    })
    .refine(
      (v) =>
        (v.startDate === undefined) === (v.endDate === undefined) &&
        (!v.startDate || !v.endDate || v.startDate < v.endDate),
    ),
]);
const first = "00000000-0000-0000-0000-000000000000";
const scanLimit = 50;
const normalize = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const words = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/** Bounded Levenshtein comparison; callers opt into the permitted distance. */
function near(left: string, right: string, maxEdits: number): boolean {
  const a = Array.from(left),
    b = Array.from(right);
  if (
    Math.abs(a.length - b.length) > maxEdits ||
    a.length > 256 ||
    b.length > 256
  )
    return false;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = new Array<number>(b.length + 1).fill(maxEdits + 1);
    if (i <= maxEdits) row[0] = i;
    for (
      let j = Math.max(1, i - maxEdits);
      j <= Math.min(b.length, i + maxEdits);
      j++
    ) {
      row[j] = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = row;
  }
  return previous[b.length] <= maxEdits;
}

function matches(
  query: string,
  queryWords: string[],
  fields: readonly string[],
  maxEdits: number,
): boolean {
  const normalized = fields.map(normalize);
  if (normalized.some((field) => field.includes(query))) return true;
  const candidates = normalized.flatMap(words);
  return queryWords.every((word) =>
    candidates.some((candidate) => near(word, candidate, maxEdits)),
  );
}

/** Explicit, bounded scan over the owner's data; no query text is persisted or logged. */
export function createTolerantSearchRouter({
  prisma,
  clock,
  channel,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel);
  router
    .route("/")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      protectAuthRequest(origin, "POST"),
      readAuthJson,
      async (request, response) => {
        const parsed = schema.safeParse(request.body);
        if (!parsed.success) {
          response.status(400).end();
          return;
        }
        const input = parsed.data,
          query = normalize(input.text),
          queryWords = words(query);
        if (!queryWords.length) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const result = await prisma.$transaction(async (tx) => {
            const actor = await authenticateAccessToken(tx, token, clock);
            if (!actor) return { status: "unauthorized" as const };
            const category = input.categoryId ?? null;
            const priority = input.priority ?? null;
            const assignee =
              input.type === "TIMED" ? (input.assigneeId ?? null) : null;
            if (category) {
              const [owned] = await tx.$queryRaw<
                Array<{ id: string }>
              >`SELECT id FROM categories WHERE id = ${category}::uuid AND owner_id = ${actor.userId}::uuid`;
              if (!owned) return { status: "not-found" as const };
            }
            type Common = {
              id: string;
              title: string;
              reason: string;
              place: string;
              priority: string;
              version: number;
            };
            if (input.type === "TIMED") {
              const rangeStart = input.rangeStart
                  ? new Date(input.rangeStart)
                  : null,
                rangeEnd = input.rangeEnd ? new Date(input.rangeEnd) : null;
              if (input.cursor) {
                const [anchor] = await tx.$queryRaw<
                  Array<{ id: string }>
                >`SELECT a.id FROM timed_appointments a WHERE a.id = ${input.cursor}::uuid AND a.owner_id = ${actor.userId}::uuid AND a.deleted_at IS NULL AND (${priority}::text IS NULL OR a.priority = ${priority})
              AND (${category}::uuid IS NULL OR EXISTS (SELECT 1 FROM timed_appointment_categories c WHERE c.appointment_id = a.id AND c.owner_id = a.owner_id AND c.category_id = ${category}::uuid))
              AND (${assignee}::uuid IS NULL OR EXISTS (SELECT 1 FROM appointment_assignments x WHERE x.owner_id = a.owner_id AND x.appointment_id = a.id AND x.assignee_id = ${assignee}::uuid AND x.removed_at IS NULL AND (x.assignee_id = a.owner_id OR EXISTS (SELECT 1 FROM owner_assistant_links l WHERE l.owner_id = a.owner_id AND l.assistant_id = x.assignee_id AND l.status = 'ACTIVE' AND l.revision = x.link_revision))))
              AND (${rangeStart}::timestamptz IS NULL OR (a.starts_at < ${rangeEnd}::timestamptz AND (a.ends_at > ${rangeStart}::timestamptz OR (a.ends_at IS NULL AND a.starts_at >= ${rangeStart}::timestamptz))))`;
                if (!anchor) return { status: "invalid" as const };
              }
              const rows = await tx.$queryRaw<
                Array<
                  Common & {
                    starts_at: Date;
                    ends_at: Date | null;
                    cancelled_at: Date | null;
                    completed_at: Date | null;
                    category_names: string[];
                  }
                >
              >`
            SELECT a.id,a.title,a.reason,a.place,a.priority,a.starts_at,a.ends_at,a.cancelled_at,a.completed_at,a.version,
              ARRAY(SELECT c.name FROM timed_appointment_categories ac
                JOIN categories c ON c.id = ac.category_id AND c.owner_id = ac.owner_id
                WHERE ac.appointment_id = a.id AND ac.owner_id = a.owner_id) AS category_names
            FROM timed_appointments a
            WHERE a.owner_id = ${actor.userId}::uuid AND a.deleted_at IS NULL AND (${priority}::text IS NULL OR a.priority = ${priority}) AND a.id > ${input.cursor ?? first}::uuid
              AND (${category}::uuid IS NULL OR EXISTS (SELECT 1 FROM timed_appointment_categories c WHERE c.appointment_id = a.id AND c.owner_id = a.owner_id AND c.category_id = ${category}::uuid))
              AND (${assignee}::uuid IS NULL OR EXISTS (SELECT 1 FROM appointment_assignments x WHERE x.owner_id = a.owner_id AND x.appointment_id = a.id AND x.assignee_id = ${assignee}::uuid AND x.removed_at IS NULL AND (x.assignee_id = a.owner_id OR EXISTS (SELECT 1 FROM owner_assistant_links l WHERE l.owner_id = a.owner_id AND l.assistant_id = x.assignee_id AND l.status = 'ACTIVE' AND l.revision = x.link_revision))))
              AND (${rangeStart}::timestamptz IS NULL OR (a.starts_at < ${rangeEnd}::timestamptz AND (a.ends_at > ${rangeStart}::timestamptz OR (a.ends_at IS NULL AND a.starts_at >= ${rangeStart}::timestamptz))))
            ORDER BY a.id LIMIT ${scanLimit + 1}
          `;
              const current = await authenticateAccessToken(tx, token, clock);
              if (!current || current.sessionId !== actor.sessionId)
                return { status: "unauthorized" as const };
              const scanned = rows.slice(0, scanLimit);
              return {
                status: "ok" as const,
                items: scanned
                  .filter((r) =>
                    matches(
                      query,
                      queryWords,
                      [r.title, r.reason, r.place, ...r.category_names],
                      input.maxEdits,
                    ),
                  )
                  .map((r) => ({
                    id: r.id,
                    type: "TIMED",
                    title: r.title,
                    startsAt: r.starts_at,
                    endsAt: r.ends_at,
                    cancelledAt: r.cancelled_at,
                    completedAt: r.completed_at,
                    priority: r.priority,
                    version: r.version,
                  })),
                nextCursor:
                  rows.length > scanLimit
                    ? scanned[scanned.length - 1].id
                    : null,
              };
            }
            const startDate = input.startDate ?? null,
              endDate = input.endDate ?? null;
            if (input.cursor) {
              const [anchor] = await tx.$queryRaw<
                Array<{ id: string }>
              >`SELECT a.id FROM civil_appointments a WHERE a.id = ${input.cursor}::uuid AND a.owner_id = ${actor.userId}::uuid AND a.deleted_at IS NULL AND (${priority}::text IS NULL OR a.priority = ${priority}) AND a.temporal_type = ${input.type}
            AND (${category}::uuid IS NULL OR EXISTS (SELECT 1 FROM civil_appointment_categories c WHERE c.appointment_id = a.id AND c.owner_id = a.owner_id AND c.category_id = ${category}::uuid))
            AND (${startDate}::date IS NULL OR (a.start_date < ${endDate}::date AND ((a.temporal_type = 'DATE_ONLY' AND a.start_date >= ${startDate}::date) OR (a.temporal_type = 'ALL_DAY' AND a.end_date > ${startDate}::date))))`;
              if (!anchor) return { status: "invalid" as const };
            }
            const rows = await tx.$queryRaw<
              Array<
                Common & {
                  start_date: string;
                  end_date: string | null;
                  cancelled_at: Date | null;
                  completed_at: Date | null;
                  category_names: string[];
                  recurrence: {
                    seriesId: string;
                    ordinal: number;
                    nominalDate: string;
                    sourceRevision: number;
                  } | null;
                }
              >
            >`
          SELECT a.id,a.title,a.reason,a.place,a.priority,to_char(a.start_date,'YYYY-MM-DD') AS start_date,to_char(a.end_date,'YYYY-MM-DD') AS end_date,a.version,a.cancelled_at,a.completed_at,
            ARRAY(SELECT c.name FROM civil_appointment_categories ac JOIN categories c ON c.id = ac.category_id AND c.owner_id = ac.owner_id
              WHERE ac.appointment_id = a.id AND ac.owner_id = a.owner_id) AS category_names,
            (SELECT json_build_object('seriesId', o.series_id, 'ordinal', o.ordinal, 'nominalDate', to_char(o.nominal_date, 'YYYY-MM-DD'), 'sourceRevision', o.source_revision)
              FROM civil_recurrence_occurrences o WHERE o.appointment_id = a.id AND o.owner_id = a.owner_id) AS recurrence
          FROM civil_appointments a WHERE a.owner_id = ${actor.userId}::uuid AND a.deleted_at IS NULL AND (${priority}::text IS NULL OR a.priority = ${priority}) AND a.temporal_type = ${input.type} AND a.id > ${input.cursor ?? first}::uuid
            AND (${category}::uuid IS NULL OR EXISTS (SELECT 1 FROM civil_appointment_categories c WHERE c.appointment_id = a.id AND c.owner_id = a.owner_id AND c.category_id = ${category}::uuid))
            AND (${startDate}::date IS NULL OR (a.start_date < ${endDate}::date AND ((a.temporal_type = 'DATE_ONLY' AND a.start_date >= ${startDate}::date) OR (a.temporal_type = 'ALL_DAY' AND a.end_date > ${startDate}::date))))
          ORDER BY a.id LIMIT ${scanLimit + 1}
        `;
            const current = await authenticateAccessToken(tx, token, clock);
            if (!current || current.sessionId !== actor.sessionId)
              return { status: "unauthorized" as const };
            const scanned = rows.slice(0, scanLimit);
            return {
              status: "ok" as const,
              items: scanned
                .filter((r) =>
                  matches(
                    query,
                    queryWords,
                    [r.title, r.reason, r.place, ...r.category_names],
                    input.maxEdits,
                  ),
                )
                .map((r) => ({
                  id: r.id,
                  type: input.type,
                  title: r.title,
                  startDate: r.start_date,
                  cancelledAt: r.cancelled_at,
                  completedAt: r.completed_at,
                  priority: r.priority,
                  recurrence: r.recurrence,
                  ...(input.type === "ALL_DAY" ? { endDate: r.end_date } : {}),
                  version: r.version,
                })),
              nextCursor:
                rows.length > scanLimit ? scanned[scanned.length - 1].id : null,
            };
          });
          if (result.status === "unauthorized") {
            response.status(401).end();
            return;
          }
          if (result.status === "not-found") {
            response.status(404).end();
            return;
          }
          if (result.status === "invalid") {
            response.status(400).end();
            return;
          }
          sendAuthJson(response, 200, {
            items: result.items,
            nextCursor: result.nextCursor,
          });
        } catch {
          response.status(503).end();
        }
      },
    );
  return router;
}
