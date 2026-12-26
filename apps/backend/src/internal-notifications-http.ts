import type { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import { queryOwnChangeRequests } from "./collaboration-queries.js";
import { queryAssignedAgenda } from "./assigned-agenda.js";

const uuid = z.uuid();
const initial = "00000000-0000-0000-0000-000000000000";
const pageSize = 50;

/** Neutral metadata only. Resource details require their own current authorization. */
export function createInternalNotificationsRouter({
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
  const list = async (
    request: import("express").Request,
    response: import("express").Response,
  ) => {
    const cursor = request.params.cursor
      ? uuid.safeParse(request.params.cursor)
      : null;
    if (cursor && !cursor.success) {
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
        if (cursor?.success) {
          const [anchor] = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM internal_notifications WHERE id = ${cursor.data}::uuid AND recipient_id = ${actor.userId}::uuid
          `;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{ id: string; kind: string; created_at: Date }>
        >`
          SELECT id, kind, created_at FROM internal_notifications
          WHERE recipient_id = ${actor.userId}::uuid AND id > ${cursor?.success ? cursor.data : initial}::uuid
          ORDER BY id LIMIT ${pageSize + 1}
        `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, pageSize);
        return {
          status: "ok" as const,
          items: page.map((row) => ({
            id: row.id,
            kind: row.kind,
            createdAt: row.created_at,
          })),
          nextCursor: rows.length > pageSize ? page[page.length - 1].id : null,
        };
      });
      if (result.status === "unauthorized") {
        response.status(401).end();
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
  for (const path of ["/", "/page/:cursor"]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(protectAuthRequest(origin, "GET"), list);
  }
  router
    .route("/:id/change-request")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), async (request, response) => {
      const id = uuid.safeParse(request.params.id);
      if (!id.success) {
        response.status(400).end();
        return;
      }
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const lookup = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return { status: "unauthorized" as const };
          const [notification] = await tx.$queryRaw<
            Array<{ change_request_id: string }>
          >`
            SELECT change_request_id FROM internal_notifications
            WHERE id = ${id.data}::uuid AND recipient_id = ${actor.userId}::uuid
              AND kind IN ('CHANGE_REQUEST_CREATED', 'CHANGE_REQUEST_REJECTED', 'CHANGE_REQUEST_WITHDRAWN', 'CHANGE_REQUEST_APPLIED')
          `;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          return notification
            ? {
                status: "ok" as const,
                requestId: notification.change_request_id,
              }
            : { status: "not-found" as const };
        });
        if (lookup.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (lookup.status === "not-found") {
          response.status(404).end();
          return;
        }
        const result = await queryOwnChangeRequests(prisma, token, clock, {
          kind: "detail",
          id: lookup.requestId,
        });
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status !== "ok" || !result.items[0]) {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, result.items[0]);
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/:id/assigned-appointment")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), async (request, response) => {
      const id = uuid.safeParse(request.params.id);
      if (!id.success) {
        response.status(400).end();
        return;
      }
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const lookup = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return { status: "unauthorized" as const };
          const [row] = await tx.$queryRaw<
            Array<{
              owner_id: string;
              appointment_id: string;
              assignment_id: string;
            }>
          >`
            SELECT x.owner_id, x.appointment_id, n.assignment_id FROM internal_notifications n
            JOIN appointment_assignments x ON x.id = n.assignment_id AND x.assignee_id = n.recipient_id
            WHERE n.id = ${id.data}::uuid AND n.recipient_id = ${actor.userId}::uuid AND n.kind IN ('ASSIGNMENT_REASSIGNED_TO', 'ASSIGNMENT_CREATED')
          `;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          return row
            ? {
                status: "ok" as const,
                ownerId: row.owner_id,
                appointmentId: row.appointment_id,
                assignmentId: row.assignment_id,
              }
            : { status: "not-found" as const };
        });
        if (lookup.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (lookup.status !== "ok") {
          response.status(404).end();
          return;
        }
        const result = await queryAssignedAgenda(
          prisma,
          token,
          clock,
          lookup.ownerId,
          { kind: "detail", id: lookup.appointmentId },
        );
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (
          result.status !== "ok" ||
          !result.items[0] ||
          result.items[0].assignmentId !== lookup.assignmentId
        ) {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, result.items[0]);
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/:id/reminder-confirmation")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), async (request, response) => {
      const id = uuid.safeParse(request.params.id);
      if (!id.success) {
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
          const [row] = await tx.$queryRaw<
            Array<{ appointment_id: string; title: string; version: number }>
          >`
            SELECT a.id AS appointment_id, a.title, a.version FROM internal_notifications n
            JOIN assignment_reminder_confirmations p ON p.assignment_id = n.assignment_id
            JOIN appointment_assignments x ON x.id = p.assignment_id AND x.owner_id = p.owner_id AND x.appointment_id = p.appointment_id
            JOIN timed_appointments a ON a.id = p.appointment_id AND a.owner_id = p.owner_id
            LEFT JOIN owner_assistant_links l ON l.owner_id = x.owner_id AND l.assistant_id = x.assignee_id
            WHERE n.id = ${id.data}::uuid AND n.kind = 'ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED'
              AND n.recipient_id = ${actor.userId}::uuid AND p.owner_id = ${actor.userId}::uuid AND p.confirmed_at IS NULL
              AND x.removed_at IS NULL AND x.completed_at IS NULL
              AND (x.assignee_id = p.owner_id OR (a.visibility = 'SHARED' AND agenda_viewer_allowed(a.viewer_links, a.owner_id, x.assignee_id) AND l.status = 'ACTIVE' AND l.revision = x.link_revision))
              AND a.deleted_at IS NULL AND a.cancelled_at IS NULL AND a.completed_at IS NULL
            FOR SHARE OF p, x, a
          `;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          return row
            ? {
                status: "ok" as const,
                appointmentId: row.appointment_id,
                title: row.title,
                version: row.version,
              }
            : { status: "not-found" as const };
        });
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status !== "ok") {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, {
          appointmentId: result.appointmentId,
          title: result.title,
          version: result.version,
        });
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/:id/assignment-progress")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), async (request, response) => {
      const id = uuid.safeParse(request.params.id);
      if (!id.success) {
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
          const [row] = await tx.$queryRaw<
            Array<{
              appointment_id: string;
              assignee_id: string;
              title: string;
              revision: number;
              current_version: number;
              kind: string;
            }>
          >`
            SELECT a.id AS appointment_id, x.assignee_id, a.title, n.appointment_revision AS revision, a.version AS current_version, n.kind
            FROM internal_notifications n JOIN appointment_assignments x ON x.id = n.assignment_id
            JOIN timed_appointments a ON a.id = x.appointment_id AND a.owner_id = x.owner_id
            WHERE n.id = ${id.data}::uuid AND n.recipient_id = ${actor.userId}::uuid AND x.owner_id = ${actor.userId}::uuid
              AND n.kind IN ('ASSIGNMENT_ACKNOWLEDGED', 'ASSIGNMENT_COMPLETED') AND a.deleted_at IS NULL
            FOR SHARE OF n, x, a
          `;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          return row
            ? {
                status: "ok" as const,
                item: {
                  appointmentId: row.appointment_id,
                  assigneeId: row.assignee_id,
                  title: row.title,
                  revision: row.revision,
                  currentVersion: row.current_version,
                  kind: row.kind,
                },
              }
            : { status: "not-found" as const };
        });
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status !== "ok") {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, result.item);
      } catch {
        response.status(503).end();
      }
    });
  return router;
}
