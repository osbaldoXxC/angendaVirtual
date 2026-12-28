import { sendCalendarPage } from "./agenda-cache.js";
import type { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import { civilDate } from "./civil-temporal.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const common = {
  text: z.string().trim().min(1).max(256).optional(),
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
      (value) =>
        (value.rangeStart === undefined) === (value.rangeEnd === undefined) &&
        (!value.rangeStart ||
          !value.rangeEnd ||
          (Number.isFinite(Date.parse(value.rangeStart)) &&
            Number.isFinite(Date.parse(value.rangeEnd)) &&
            Date.parse(value.rangeStart) < Date.parse(value.rangeEnd))) &&
        (value.text !== undefined ||
          value.categoryId !== undefined ||
          value.assigneeId !== undefined ||
          value.rangeStart !== undefined ||
          value.priority !== undefined),
    ),
  z
    .strictObject({
      ...common,
      type: z.enum(["DATE_ONLY", "ALL_DAY"]),
      startDate: civilDate.optional(),
      endDate: civilDate.optional(),
    })
    .refine(
      (value) =>
        (value.startDate === undefined) === (value.endDate === undefined) &&
        (!value.startDate ||
          !value.endDate ||
          value.startDate < value.endDate) &&
        (value.text !== undefined ||
          value.categoryId !== undefined ||
          value.startDate !== undefined ||
          value.priority !== undefined),
    ),
]);
const initial = "00000000-0000-0000-0000-000000000000";
const pageSize = 50;

/** Searches the signed-in owner's current appointments; no fuzzy matching or inference. */
export function createOwnedAppointmentSearchRouter({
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
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const input = parsed.data;
        try {
          const result = await prisma.$transaction(async (tx) => {
            const actor = await authenticateAccessToken(tx, token, clock);
            if (!actor) return { status: "unauthorized" as const };
            const text = input.text ?? null;
            const categoryId = input.categoryId ?? null;
            const priority = input.priority ?? null;
            const assigneeId =
              input.type === "TIMED" ? (input.assigneeId ?? null) : null;
            const rangeStart =
              input.type === "TIMED" && input.rangeStart
                ? new Date(input.rangeStart)
                : null;
            const rangeEnd =
              input.type === "TIMED" && input.rangeEnd
                ? new Date(input.rangeEnd)
                : null;
            if (categoryId) {
              const [category] = await tx.$queryRaw<Array<{ id: string }>>`
              SELECT id FROM categories WHERE id = ${categoryId}::uuid AND owner_id = ${actor.userId}::uuid
            `;
              if (!category) return { status: "not-found" as const };
            }
            if (input.type === "TIMED") {
              if (input.cursor) {
                const [anchor] = await tx.$queryRaw<Array<{ id: string }>>`
                SELECT a.id FROM timed_appointments a WHERE a.id = ${input.cursor}::uuid AND a.owner_id = ${actor.userId}::uuid
                  AND a.deleted_at IS NULL AND (${priority}::text IS NULL OR a.priority = ${priority}) AND (${text}::text IS NULL OR position(lower(${text}) in lower(a.title)) > 0 OR position(lower(${text}) in lower(a.reason)) > 0 OR position(lower(${text}) in lower(a.place)) > 0 OR EXISTS (
                    SELECT 1 FROM timed_appointment_categories ac JOIN categories cat
                      ON cat.id = ac.category_id AND cat.owner_id = ac.owner_id
                    WHERE ac.appointment_id = a.id AND ac.owner_id = a.owner_id
                      AND position(lower(${text}) in lower(cat.name)) > 0))
                  AND (${categoryId}::uuid IS NULL OR EXISTS (SELECT 1 FROM timed_appointment_categories c WHERE c.owner_id = a.owner_id AND c.appointment_id = a.id AND c.category_id = ${categoryId}::uuid))
                  AND (${assigneeId}::uuid IS NULL OR EXISTS (SELECT 1 FROM appointment_assignments x WHERE x.owner_id = a.owner_id AND x.appointment_id = a.id AND x.assignee_id = ${assigneeId}::uuid AND x.removed_at IS NULL AND (x.assignee_id = a.owner_id OR EXISTS (SELECT 1 FROM owner_assistant_links l WHERE l.owner_id = a.owner_id AND l.assistant_id = x.assignee_id AND l.status = 'ACTIVE' AND l.revision = x.link_revision))))
                  AND (${rangeStart}::timestamptz IS NULL OR (a.starts_at < ${rangeEnd}::timestamptz AND (a.ends_at > ${rangeStart}::timestamptz OR (a.ends_at IS NULL AND a.starts_at >= ${rangeStart}::timestamptz))))
              `;
                if (!anchor) return { status: "invalid" as const };
              }
              const rows = await tx.$queryRaw<
                Array<{
                  id: string;
                  title: string;
                  starts_at: Date;
                  ends_at: Date | null;
                  cancelled_at: Date | null;
                  completed_at: Date | null;
                  priority: string;
                  version: number;
                }>
              >`
              SELECT a.id, a.title, a.starts_at, a.ends_at, a.cancelled_at, a.completed_at, a.priority, a.version FROM timed_appointments a
              WHERE a.owner_id = ${actor.userId}::uuid AND a.deleted_at IS NULL AND (${priority}::text IS NULL OR a.priority = ${priority}) AND a.id > ${input.cursor ?? initial}::uuid
                AND (${text}::text IS NULL OR position(lower(${text}) in lower(a.title)) > 0 OR position(lower(${text}) in lower(a.reason)) > 0 OR position(lower(${text}) in lower(a.place)) > 0 OR EXISTS (
                    SELECT 1 FROM timed_appointment_categories ac JOIN categories cat
                      ON cat.id = ac.category_id AND cat.owner_id = ac.owner_id
                    WHERE ac.appointment_id = a.id AND ac.owner_id = a.owner_id
                      AND position(lower(${text}) in lower(cat.name)) > 0))
                AND (${categoryId}::uuid IS NULL OR EXISTS (SELECT 1 FROM timed_appointment_categories c WHERE c.owner_id = a.owner_id AND c.appointment_id = a.id AND c.category_id = ${categoryId}::uuid))
                AND (${assigneeId}::uuid IS NULL OR EXISTS (SELECT 1 FROM appointment_assignments x WHERE x.owner_id = a.owner_id AND x.appointment_id = a.id AND x.assignee_id = ${assigneeId}::uuid AND x.removed_at IS NULL AND (x.assignee_id = a.owner_id OR EXISTS (SELECT 1 FROM owner_assistant_links l WHERE l.owner_id = a.owner_id AND l.assistant_id = x.assignee_id AND l.status = 'ACTIVE' AND l.revision = x.link_revision))))
                AND (${rangeStart}::timestamptz IS NULL OR (a.starts_at < ${rangeEnd}::timestamptz AND (a.ends_at > ${rangeStart}::timestamptz OR (a.ends_at IS NULL AND a.starts_at >= ${rangeStart}::timestamptz))))
              ORDER BY a.id LIMIT ${pageSize + 1}
            `;
              const current = await authenticateAccessToken(tx, token, clock);
              if (!current || current.sessionId !== actor.sessionId)
                return { status: "unauthorized" as const };
              const page = rows.slice(0, pageSize);
              return {
                status: "ok" as const,
                actor,
                items: page.map((row) => ({
                  id: row.id,
                  type: "TIMED",
                  title: row.title,
                  startsAt: row.starts_at,
                  endsAt: row.ends_at,
                  cancelledAt: row.cancelled_at,
                  completedAt: row.completed_at,
                  priority: row.priority,
                  version: row.version,
                })),
                nextCursor:
                  rows.length > pageSize ? page[page.length - 1].id : null,
              };
            }
            const startDate = input.startDate ?? null,
              endDate = input.endDate ?? null;
            if (input.cursor) {
              const [anchor] = await tx.$queryRaw<Array<{ id: string }>>`
              SELECT a.id FROM civil_appointments a WHERE a.id = ${input.cursor}::uuid AND a.owner_id = ${actor.userId}::uuid AND a.deleted_at IS NULL AND (${priority}::text IS NULL OR a.priority = ${priority}) AND a.temporal_type = ${input.type}
                AND (${text}::text IS NULL OR position(lower(${text}) in lower(a.title)) > 0 OR position(lower(${text}) in lower(a.reason)) > 0 OR position(lower(${text}) in lower(a.place)) > 0 OR EXISTS (
                  SELECT 1 FROM civil_appointment_categories ac JOIN categories cat ON cat.id = ac.category_id AND cat.owner_id = ac.owner_id
                  WHERE ac.appointment_id = a.id AND ac.owner_id = a.owner_id AND position(lower(${text}) in lower(cat.name)) > 0))
                AND (${categoryId}::uuid IS NULL OR EXISTS (SELECT 1 FROM civil_appointment_categories c WHERE c.owner_id = a.owner_id AND c.appointment_id = a.id AND c.category_id = ${categoryId}::uuid))
                AND (${startDate}::date IS NULL OR (start_date < ${endDate}::date AND ((temporal_type = 'DATE_ONLY' AND start_date >= ${startDate}::date) OR (temporal_type = 'ALL_DAY' AND end_date > ${startDate}::date))))
            `;
              if (!anchor) return { status: "invalid" as const };
            }
            const rows = await tx.$queryRaw<
              Array<{
                id: string;
                title: string;
                start_date: string;
                end_date: string | null;
                priority: string;
                version: number;
                cancelled_at: Date | null;
                completed_at: Date | null;
                recurrence: {
                  seriesId: string;
                  ordinal: number;
                  nominalDate: string;
                  sourceRevision: number;
                } | null;
              }>
            >`
            SELECT id, title, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, priority, version, cancelled_at, completed_at,
              (SELECT json_build_object('seriesId', o.series_id, 'ordinal', o.ordinal, 'nominalDate', to_char(o.nominal_date, 'YYYY-MM-DD'), 'sourceRevision', o.source_revision)
               FROM civil_recurrence_occurrences o WHERE o.appointment_id = a.id AND o.owner_id = a.owner_id) AS recurrence
            FROM civil_appointments a WHERE owner_id = ${actor.userId}::uuid AND deleted_at IS NULL AND (${priority}::text IS NULL OR priority = ${priority}) AND temporal_type = ${input.type} AND id > ${input.cursor ?? initial}::uuid
              AND (${text}::text IS NULL OR position(lower(${text}) in lower(a.title)) > 0 OR position(lower(${text}) in lower(a.reason)) > 0 OR position(lower(${text}) in lower(a.place)) > 0 OR EXISTS (
                SELECT 1 FROM civil_appointment_categories ac JOIN categories cat ON cat.id = ac.category_id AND cat.owner_id = ac.owner_id
                WHERE ac.appointment_id = a.id AND ac.owner_id = a.owner_id AND position(lower(${text}) in lower(cat.name)) > 0))
              AND (${categoryId}::uuid IS NULL OR EXISTS (SELECT 1 FROM civil_appointment_categories c WHERE c.owner_id = a.owner_id AND c.appointment_id = a.id AND c.category_id = ${categoryId}::uuid))
              AND (${startDate}::date IS NULL OR (start_date < ${endDate}::date AND ((temporal_type = 'DATE_ONLY' AND start_date >= ${startDate}::date) OR (temporal_type = 'ALL_DAY' AND end_date > ${startDate}::date))))
            ORDER BY id LIMIT ${pageSize + 1}
          `;
            const current = await authenticateAccessToken(tx, token, clock);
            if (!current || current.sessionId !== actor.sessionId)
              return { status: "unauthorized" as const };
            const page = rows.slice(0, pageSize);
            return {
              status: "ok" as const,
              actor,
              items: page.map((row) => ({
                id: row.id,
                type: input.type,
                title: row.title,
                startDate: row.start_date,
                cancelledAt: row.cancelled_at,
                completedAt: row.completed_at,
                priority: row.priority,
                recurrence: row.recurrence,
                ...(input.type === "ALL_DAY" ? { endDate: row.end_date } : {}),
                version: row.version,
              })),
              nextCursor:
                rows.length > pageSize ? page[page.length - 1].id : null,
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
          sendCalendarPage(request, response, result.actor, {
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
