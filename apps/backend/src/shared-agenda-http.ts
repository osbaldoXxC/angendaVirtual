import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { querySharedAgenda } from "./shared-agenda.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { civilAppointmentInRange, civilRange } from "./civil-temporal.js";
import { z } from "zod";

export function createSharedAgendaRouter({
  prisma,
  clock,
  channel,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel),
    get = protectAuthRequest(origin, "GET");
  router
    .route("/:ownerId/civil/item/:id")
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, async (request, response) => {
      const owner = z
          .uuid()
          .transform((v) => v.toLowerCase())
          .safeParse(request.params.ownerId),
        id = z
          .uuid()
          .transform((v) => v.toLowerCase())
          .safeParse(request.params.id);
      if (!owner.success || !id.success) {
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
          if (actor.userId === owner.data)
            return { status: "not-found" as const };
          const [link] = await tx.$queryRaw<
            Array<{ status: string }>
          >`SELECT status::text AS status FROM owner_assistant_links WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid FOR SHARE`;
          if (!link || link.status !== "ACTIVE")
            return { status: "not-found" as const };
          const [row] = await tx.$queryRaw<
            Array<{
              id: string;
              title: string;
              reason: string;
              place: string;
              address: string | null;
              modality: string;
              custom_modality_name: string | null;
              meeting_link: string | null;
              phone_number: string | null;
              priority: string;
              temporal_type: string;
              start_date: string;
              end_date: string | null;
              busy: boolean | null;
              version: number;
              cancelled_at: Date | null;
              completed_at: Date | null;
              category_names: string[];
            }>
          >`
          SELECT a.id, a.title, a.reason, a.place, a.address, a.modality, a.custom_modality_name, a.meeting_link, a.phone_number, a.priority, a.temporal_type,
            to_char(a.start_date,'YYYY-MM-DD') AS start_date, to_char(a.end_date,'YYYY-MM-DD') AS end_date,
            a.busy, a.version, a.cancelled_at, a.completed_at,
            ARRAY(SELECT c.name FROM civil_appointment_categories ac JOIN categories c ON c.id = ac.category_id AND c.owner_id = ac.owner_id WHERE ac.appointment_id = a.id AND ac.owner_id = a.owner_id ORDER BY c.name, c.id) AS category_names
          FROM civil_appointments a WHERE a.id = ${id.data}::uuid AND a.owner_id = ${owner.data}::uuid AND a.deleted_at IS NULL AND a.visibility = 'SHARED' AND agenda_viewer_allowed(a.viewer_links, a.owner_id, ${actor.userId}::uuid) FOR SHARE OF a`;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          if (!row) return { status: "not-found" as const };
          return {
            status: "ok" as const,
            item: {
              id: row.id,
              title: row.title,
              reason: row.reason,
              place: row.place,
              address: row.address,
              modality: row.modality,
              customModalityName: row.custom_modality_name,
              meetingLink: row.meeting_link,
              phoneNumber: row.phone_number,
              priority: row.priority,
              type: row.temporal_type,
              startDate: row.start_date,
              ...(row.temporal_type === "ALL_DAY"
                ? { endDate: row.end_date, busy: row.busy }
                : {}),
              version: row.version,
              cancelledAt: row.cancelled_at,
              completedAt: row.completed_at,
              categoryNames: row.category_names,
            },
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
        sendAuthJson(response, 200, result.item);
      } catch {
        response.status(503).end();
      }
    });
  const listCivil: RequestHandler = async (request, response) => {
    const owner = z
      .uuid()
      .transform((value) => value.toLowerCase())
      .safeParse(request.params.ownerId);
    const cursor =
      request.params.cursor === undefined
        ? null
        : z.uuid().safeParse(request.params.cursor);
    const range = civilRange.safeParse({
      start: request.params.start,
      end: request.params.end,
    });
    if (!owner.success || !range.success || (cursor && !cursor.success)) {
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
        if (actor.userId === owner.data)
          return { status: "not-found" as const };
        const [link] = await tx.$queryRaw<Array<{ status: string }>>`
          SELECT status::text AS status FROM owner_assistant_links WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid FOR SHARE
        `;
        if (!link || link.status !== "ACTIVE") {
          const current = await authenticateAccessToken(tx, token, clock);
          return current?.sessionId === actor.sessionId
            ? { status: "not-found" as const }
            : { status: "unauthorized" as const };
        }
        const inRange = civilAppointmentInRange(
          range.data.start,
          range.data.end,
        );
        if (cursor?.success) {
          const [anchor] = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM civil_appointments WHERE id = ${cursor.data}::uuid AND owner_id = ${owner.data}::uuid AND deleted_at IS NULL AND visibility = 'SHARED' AND agenda_viewer_allowed(viewer_links, owner_id, ${actor.userId}::uuid) AND ${inRange}
          `;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            title: string;
            reason: string;
            place: string;
            temporal_type: string;
            start_date: string;
            end_date: string | null;
            busy: boolean | null;
            version: number;
            cancelled_at: Date | null;
            completed_at: Date | null;
            category_names: string[];
          }>
        >`
          SELECT id, title, reason, place, temporal_type, to_char(start_date, 'YYYY-MM-DD') AS start_date,
            to_char(end_date, 'YYYY-MM-DD') AS end_date, busy, version, cancelled_at, completed_at,
            ARRAY(SELECT c.name FROM civil_appointment_categories ac JOIN categories c ON c.id = ac.category_id AND c.owner_id = ac.owner_id
              WHERE ac.appointment_id = a.id AND ac.owner_id = a.owner_id ORDER BY c.name, c.id) AS category_names
          FROM civil_appointments a WHERE owner_id = ${owner.data}::uuid AND deleted_at IS NULL AND visibility = 'SHARED' AND agenda_viewer_allowed(viewer_links, owner_id, ${actor.userId}::uuid) AND ${inRange}
            AND id > ${cursor?.success ? cursor.data : "00000000-0000-0000-0000-000000000000"}::uuid ORDER BY id LIMIT 51 FOR SHARE
        `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, 50);
        return {
          status: "ok" as const,
          items: page.map((row) => ({
            id: row.id,
            title: row.title,
            reason: row.reason,
            place: row.place,
            type: row.temporal_type,
            startDate: row.start_date,
            cancelledAt: row.cancelled_at,
            completedAt: row.completed_at,
            categoryNames: row.category_names,
            ...(row.temporal_type === "ALL_DAY"
              ? { endDate: row.end_date, busy: row.busy }
              : {}),
            version: row.version,
          })),
          nextCursor: rows.length > 50 ? page[page.length - 1].id : null,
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
  };
  for (const path of [
    "/:ownerId/civil/:start/:end",
    "/:ownerId/civil/:start/:end/:cursor",
  ])
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listCivil);
  const list: RequestHandler = async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    const { ownerId } = request.params;
    const cursor = request.params.cursor ?? null;
    if (
      typeof ownerId !== "string" ||
      (cursor !== null && typeof cursor !== "string")
    ) {
      response.status(400).end();
      return;
    }
    try {
      const result = await querySharedAgenda(prisma, token, ownerId, clock, {
        kind: "list",
        cursor,
      });
      if (result.status === "invalid") {
        response.status(400).end();
        return;
      }
      if (result.status === "unauthorized") {
        response.status(401).end();
        return;
      }
      if (result.status !== "ok") {
        response.status(404).end();
        return;
      }
      sendAuthJson(response, 200, {
        items: result.items,
        nextCursor: result.nextCursor,
      });
    } catch {
      response.status(503).end();
    }
  };
  for (const path of [
    "/:ownerId/appointments",
    "/:ownerId/appointments/page/:cursor",
  ])
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, list);
  router
    .route("/:ownerId/appointments/:id")
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await querySharedAgenda(
          prisma,
          token,
          request.params.ownerId,
          clock,
          { kind: "detail", id: request.params.id },
        );
        if (result.status === "invalid") {
          response.status(400).end();
          return;
        }
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status !== "ok") {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, result.items[0]);
      } catch {
        response.status(503).end();
      }
    });
  return router;
}
