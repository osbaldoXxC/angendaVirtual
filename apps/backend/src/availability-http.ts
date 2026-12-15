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
const instant = z.iso.datetime({ offset: true });
const body = z.strictObject({ startsAt: instant, endsAt: instant });
const limit = 100;

/** Only busy intervals; no event identifiers or private details leave this route. */
export function createAvailabilityRouter({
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
    .route("/:ownerId/civil")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      protectAuthRequest(origin, "POST"),
      readAuthJson,
      async (request, response) => {
        const owner = uuid.safeParse(request.params.ownerId);
        const range = z
          .strictObject({ startDate: civilDate, endDate: civilDate })
          .refine((value) => value.startDate < value.endDate)
          .safeParse(request.body);
        if (!owner.success || !range.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const result = await prisma.$transaction(
            async (tx) => {
              const actor = await authenticateAccessToken(tx, token, clock);
              if (!actor) return { status: "unauthorized" as const };
              if (actor.userId === owner.data)
                return { status: "not-found" as const };
              const [link] = await tx.$queryRaw<Array<{ status: string }>>`
            SELECT status::text AS status FROM owner_assistant_links WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid FOR SHARE
          `;
              if (!link || link.status !== "ACTIVE")
                return { status: "not-found" as const };
              const rows = await tx.$queryRaw<
                Array<{ start_date: string; end_date: string }>
              >`
            SELECT to_char(GREATEST(start_date, ${range.data.startDate}::date), 'YYYY-MM-DD') AS start_date,
              to_char(LEAST(end_date, ${range.data.endDate}::date), 'YYYY-MM-DD') AS end_date
            FROM civil_appointments WHERE owner_id = ${owner.data}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL AND temporal_type = 'ALL_DAY' AND busy = TRUE
              AND start_date < ${range.data.endDate}::date AND end_date > ${range.data.startDate}::date
            ORDER BY start_date, end_date, id LIMIT ${limit + 1} FOR SHARE
          `;
              const current = await authenticateAccessToken(tx, token, clock);
              if (!current || current.sessionId !== actor.sessionId)
                return { status: "unauthorized" as const };
              const intervals: Array<{ startDate: string; endDate: string }> =
                [];
              for (const row of rows.slice(0, limit)) {
                const last = intervals[intervals.length - 1];
                if (last && row.start_date <= last.endDate) {
                  if (row.end_date > last.endDate) last.endDate = row.end_date;
                } else
                  intervals.push({
                    startDate: row.start_date,
                    endDate: row.end_date,
                  });
              }
              // This projection omits timed/date-only events, so never claim full
              // availability or reveal whether such private events exist.
              return {
                status: "ok" as const,
                intervals,
                coverage: "incomplete" as const,
              };
            },
            { isolationLevel: "RepeatableRead" },
          );
          if (result.status === "unauthorized") {
            response.status(401).end();
            return;
          }
          if (result.status === "not-found") {
            response.status(404).end();
            return;
          }
          if (result.status !== "ok") {
            response.status(503).end();
            return;
          }
          sendAuthJson(response, 200, {
            intervals: result.intervals,
            coverage: result.coverage,
          });
        } catch {
          response.status(503).end();
        }
      },
    );
  router
    .route("/:ownerId")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      protectAuthRequest(origin, "POST"),
      readAuthJson,
      async (request, response) => {
        const owner = uuid.safeParse(request.params.ownerId),
          parsed = body.safeParse(request.body);
        if (!owner.success || !parsed.success) {
          response.status(400).end();
          return;
        }
        const start = new Date(parsed.data.startsAt),
          end = new Date(parsed.data.endsAt);
        if (
          !Number.isFinite(start.getTime()) ||
          !Number.isFinite(end.getTime()) ||
          start >= end
        ) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const result = await prisma.$transaction(
            async (tx) => {
              const actor = await authenticateAccessToken(tx, token, clock);
              if (!actor) return { status: "unauthorized" as const };
              if (actor.userId === owner.data)
                return { status: "not-found" as const };
              const [link] = await tx.$queryRaw<Array<{ status: string }>>`
            SELECT status::text AS status FROM owner_assistant_links
            WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid FOR SHARE
          `;
              if (!link || link.status !== "ACTIVE")
                return { status: "not-found" as const };
              const rows = await tx.$queryRaw<
                Array<{ starts_at: Date; ends_at: Date }>
              >`
            SELECT starts_at, ends_at FROM timed_appointments
            WHERE owner_id = ${owner.data}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL
              AND ends_at IS NOT NULL AND starts_at < ${end} AND ends_at > ${start}
            ORDER BY starts_at, id LIMIT ${limit + 1} FOR SHARE
          `;
              const current = await authenticateAccessToken(tx, token, clock);
              if (!current || current.sessionId !== actor.sessionId)
                return { status: "unauthorized" as const };
              return {
                status: "ok" as const,
                intervals: rows.slice(0, limit).map((row) => ({
                  startsAt: new Date(
                    Math.max(row.starts_at.getTime(), start.getTime()),
                  ),
                  endsAt: new Date(
                    Math.min(row.ends_at.getTime(), end.getTime()),
                  ),
                })),
                coverage: "incomplete" as const,
              };
            },
            { isolationLevel: "RepeatableRead" },
          );
          if (result.status === "unauthorized") {
            response.status(401).end();
            return;
          }
          if (result.status === "not-found") {
            response.status(404).end();
            return;
          }
          if (result.status !== "ok") {
            response.status(503).end();
            return;
          }
          sendAuthJson(response, 200, {
            intervals: result.intervals,
            coverage: result.coverage,
          });
        } catch {
          response.status(503).end();
        }
      },
    );
  return router;
}
