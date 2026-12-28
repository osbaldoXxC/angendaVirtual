import { sendCalendarPage } from "./agenda-cache.js";
import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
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
import {
  createOwnedRepresentation,
  readAppointmentAccessToken,
  sendOwnedRepresentation,
} from "./timed-appointment-http.js";

const listBody = z.strictObject({
  limit: z.number().int().min(1).max(50),
  cursor: z.uuid().optional(),
});
function handle(action: RequestHandler): RequestHandler {
  return async (request, response, next) => {
    try {
      await action(request, response, next);
    } catch {
      response.status(503).end();
    }
  };
}

type Row = {
  id: string;
  calendar_id: string;
  title: string;
  reason: string;
  place: string;
  address: string | null;
  modality: string;
  custom_modality_id: string | null;
  custom_modality_name: string | null;
  meeting_link: string | null;
  phone_number: string | null;
  priority: string;
  visibility: string;
  time_zone: string;
  starts_at: Date;
  ends_at: Date | null;
  cancelled_at: Date | null;
  completed_at: Date | null;
  completion_revision: number;
  version: number;
};
function project(row: Row) {
  return {
    id: row.id,
    calendarId: row.calendar_id,
    title: row.title,
    reason: row.reason,
    place: row.place,
    address: row.address,
    modality: row.modality,
    customModalityId: row.custom_modality_id,
    customModalityName: row.custom_modality_name,
    meetingLink: row.meeting_link,
    phoneNumber: row.phone_number,
    priority: row.priority,
    visibility: row.visibility,
    timeZone: row.time_zone,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    cancelledAt: row.cancelled_at,
    completedAt: row.completed_at,
    completionRevision: row.completion_revision,
    version: row.version,
  };
}

/** Owner-only reads with live authorization and no stale response. Mount before /:id routes. */
export function createOwnedAgendaRouter({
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
    .route("/mine")
    .options(handleAuthPreflight(origin, "GET"))
    .get(
      protectAuthRequest(origin, "GET"),
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return { status: "unauthorized" as const };
          const calendar = await tx.calendar.findUnique({
            where: { ownerId: actor.userId },
            select: { id: true },
          });
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          return calendar
            ? {
                status: "ok" as const,
                representation: createOwnedRepresentation(
                  "owned-calendar-v1",
                  actor,
                  {
                    calendarId: calendar.id,
                    ownerId: actor.userId,
                  },
                ),
              }
            : { status: "not-found" as const };
        });
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status === "not-found") {
          response.status(404).end();
          return;
        }
        sendOwnedRepresentation(
          request,
          response,
          origin,
          result.representation,
        );
      }),
    );
  router
    .route("/list")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      protectAuthRequest(origin, "POST"),
      readAuthJson,
      handle(async (request, response) => {
        const parsed = listBody.safeParse(request.body);
        if (!parsed.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return { status: "unauthorized" as const };
          const calendar = await tx.calendar.findUnique({
            where: { ownerId: actor.userId },
            select: { id: true },
          });
          if (!calendar) return { status: "not-found" as const };
          let cursorStart: Date | null = null;
          if (parsed.data.cursor) {
            const rows = await tx.$queryRaw<Array<{ starts_at: Date }>>`
          SELECT starts_at FROM timed_appointments WHERE id = ${parsed.data.cursor}::uuid AND owner_id = ${actor.userId}::uuid
        `;
            if (!rows[0]) return { status: "invalid-cursor" as const };
            cursorStart = rows[0].starts_at;
          }
          const limit = parsed.data.limit + 1;
          const rows = await tx.$queryRaw<Row[]>`
        SELECT id, calendar_id, title, reason, place, address, modality, custom_modality_id, custom_modality_name, meeting_link, phone_number, priority, visibility,
          time_zone, starts_at, ends_at, cancelled_at, completed_at, completion_revision, version
        FROM timed_appointments
        WHERE owner_id = ${actor.userId}::uuid AND calendar_id = ${calendar.id}::uuid AND deleted_at IS NULL
          AND (${cursorStart}::timestamptz IS NULL OR (starts_at, id) > (${cursorStart}::timestamptz, ${parsed.data.cursor ?? null}::uuid))
        ORDER BY starts_at, id LIMIT ${limit}
      `;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          const items = rows.slice(0, parsed.data.limit);
          return {
            status: "ok" as const,
            actor,
            calendarId: calendar.id,
            items: items.map(project),
            nextCursor:
              rows.length > parsed.data.limit
                ? items[items.length - 1].id
                : null,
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
        if (result.status === "invalid-cursor") {
          response.status(400).end();
          return;
        }
        sendCalendarPage(request, response, result.actor, {
          calendarId: result.calendarId,
          items: result.items,
          nextCursor: result.nextCursor,
        });
      }),
    );
  return router;
}
