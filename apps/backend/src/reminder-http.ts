import {
  getOwnerReminderSettings,
  saveOwnerReminderSettings,
} from "./owner-reminder-settings.js";
import { createInitialReminderBatch } from "./initial-reminder-batch.js";
import { changeCivilReminders, listCivilReminders } from "./reminder-civil.js";
import {
  confirmAssignmentReminders,
  listAssignmentReminderConfirmations,
} from "./assignment-reminder-confirmation.js";
import { Prisma, type PrismaClient } from "@prisma/client";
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
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import {
  cancelOwnedReminder,
  createConfirmedReminders,
} from "./reminder-service.js";
import { authenticateAccessToken } from "./session-tokens.js";

// Apply eligibility before pagination so stale rows cannot crowd out pending work.
function pendingReminder(now: Date) {
  return Prisma.sql`
    r.cancelled_at IS NULL AND r.processed_at IS NULL AND r.confirmed_at <= ${now}
    AND r.due_at > ${now} AND r.due_at < a.starts_at
    AND a.deleted_at IS NULL AND a.cancelled_at IS NULL AND a.completed_at IS NULL
    AND a.version = r.revision AND o.cancelled_at IS NULL
    AND o.dispatched_at IS NULL AND o.delivery_attempted_at IS NULL
  `;
}

type PendingRow = {
  title: string;
  starts_at: Date;
  id: string;
  appointment_id: string;
  due_at: Date;
  revision: number;
};

function pendingPage(rows: PendingRow[], now: Date) {
  const page = rows.slice(0, 50);
  return {
    status: "ok" as const,
    // Time may have advanced while acquiring locks and rechecking the session.
    items: page
      .filter((row) => row.due_at > now)
      .map((row) => ({
        id: row.id,
        appointmentId: row.appointment_id,
        dueAt: row.due_at,
        title: row.title,
        startsAt: row.starts_at,
        revision: row.revision,
      })),
    nextCursor: rows.length > 50 ? page[page.length - 1].id : null,
  };
}

/** Mount before generic JSON parsers. Creating reminders does not send mail or
 * push; delivery remains disabled until its safety conditions are satisfied. */
export function createReminderRouter({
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
    .route("/appointment/:id/settings")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await getOwnerReminderSettings(
          prisma,
          token,
          request.params.id,
          clock,
        );
        if (result.status === "ok")
          sendAuthJson(response, 200, {
            revision: result.revision,
            defaultsMs: result.defaultsMs,
            offsetsMs: result.offsetsMs,
          });
        else
          response
            .status(
              result.status === "invalid"
                ? 400
                : result.status === "unauthorized"
                  ? 401
                  : result.status === "not-found"
                    ? 404
                    : 503,
            )
            .end();
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/settings")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      protectAuthRequest(origin, "POST"),
      readAuthJson,
      async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const result = await saveOwnerReminderSettings(
            prisma,
            token,
            request.body,
            clock,
          );
          if (result.status === "ok") {
            sendAuthJson(response, 200, {
              revision: result.revision,
              defaultsMs: result.defaultsMs,
              offsetsMs: result.offsetsMs,
            });
            return;
          }
          response
            .status(
              result.status === "invalid"
                ? 400
                : result.status === "unauthorized"
                  ? 401
                  : result.status === "not-found"
                    ? 404
                    : result.status === "version-conflict"
                      ? 412
                      : result.status === "state-conflict"
                        ? 409
                        : 503,
            )
            .end();
        } catch {
          response.status(503).end();
        }
      },
    );
  // Owner's own pending reminders, without implying that delivery occurred.
  const listMine: RequestHandler = async (request, response) => {
    const cursor =
      request.params.cursor === undefined
        ? null
        : z.uuid().safeParse(request.params.cursor);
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
        const cursorId = cursor?.success ? cursor.data : null;
        if (cursorId) {
          const [anchor] = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM scheduled_reminders WHERE id = ${cursorId}::uuid
              AND owner_id = ${actor.userId}::uuid AND recipient_id = ${actor.userId}::uuid
          `;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<PendingRow[]>`
          SELECT r.id, r.appointment_id, r.due_at, r.revision, a.title, a.starts_at
          FROM scheduled_reminders r JOIN timed_appointments a ON a.id = r.appointment_id AND a.owner_id = r.owner_id
          JOIN reminder_outbox o ON o.reminder_id = r.id
          WHERE r.owner_id = ${actor.userId}::uuid AND r.recipient_id = ${actor.userId}::uuid
            AND ${pendingReminder(clock())}
            AND (${cursorId}::uuid IS NULL OR r.id > ${cursorId}::uuid)
          ORDER BY r.id LIMIT 51 FOR SHARE OF a, r, o
        `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        return pendingPage(rows, clock());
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
  for (const path of ["/mine", "/mine/page/:cursor"]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(protectAuthRequest(origin, "GET"), listMine);
  }
  // An owner selection is only a filter; link, assignment and visibility are authoritative.
  const listReceived: RequestHandler = async (request, response) => {
    const owner = z
      .uuid()
      .transform((value) => value.toLowerCase())
      .safeParse(request.params.ownerId);
    const cursor =
      request.params.cursor === undefined
        ? null
        : z.uuid().safeParse(request.params.cursor);
    if (!owner.success || (cursor && !cursor.success)) {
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
        if (owner.data === actor.userId)
          return { status: "not-found" as const };
        const [link] = await tx.$queryRaw<
          Array<{ status: string; revision: number }>
        >`
          SELECT status::text AS status, revision FROM owner_assistant_links
          WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid FOR SHARE
        `;
        if (!link || link.status !== "ACTIVE") {
          const current = await authenticateAccessToken(tx, token, clock);
          return current?.sessionId === actor.sessionId
            ? { status: "not-found" as const }
            : { status: "unauthorized" as const };
        }
        const cursorId = cursor?.success ? cursor.data : null;
        if (cursorId) {
          const [anchor] = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM scheduled_reminders WHERE id = ${cursorId}::uuid
              AND owner_id = ${owner.data}::uuid AND recipient_id = ${actor.userId}::uuid
          `;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<PendingRow[]>`
          SELECT r.id, r.appointment_id, r.due_at, r.revision, a.title, a.starts_at FROM scheduled_reminders r
          JOIN timed_appointments a ON a.id = r.appointment_id AND a.owner_id = r.owner_id
          JOIN appointment_assignments x ON x.appointment_id = a.id AND x.owner_id = a.owner_id
            AND x.assignee_id = r.recipient_id AND x.removed_at IS NULL AND x.completed_at IS NULL AND x.link_revision = ${link.revision}
          JOIN reminder_outbox o ON o.reminder_id = r.id
          WHERE r.owner_id = ${owner.data}::uuid AND r.recipient_id = ${actor.userId}::uuid
            AND ${pendingReminder(clock())}
            AND a.visibility = 'SHARED' AND agenda_viewer_allowed(a.viewer_links, a.owner_id, r.recipient_id)
            AND NOT EXISTS (
              SELECT 1 FROM assignment_reminder_confirmations p
              WHERE p.assignment_id = x.id AND p.confirmed_at IS NULL
            )
            AND (${cursorId}::uuid IS NULL OR r.id > ${cursorId}::uuid)
          ORDER BY r.id LIMIT 51 FOR SHARE OF a, x, r, o
        `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        return pendingPage(rows, clock());
      });
      if (result.status === "unauthorized") {
        response.status(401).end();
        return;
      }
      if (result.status === "invalid") {
        response.status(400).end();
        return;
      }
      if (result.status === "not-found") {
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
    "/received/owner/:ownerId",
    "/received/owner/:ownerId/page/:cursor",
  ]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(protectAuthRequest(origin, "GET"), listReceived);
  }
  // Owner plus current, authorized assignees. This read never schedules reminders.
  const recipients: RequestHandler = async (request, response) => {
    const appointmentId = z
      .uuid()
      .transform((value) => value.toLowerCase())
      .safeParse(request.params.id);
    const cursor =
      request.params.cursor === undefined
        ? null
        : z
            .uuid()
            .transform((value) => value.toLowerCase())
            .safeParse(request.params.cursor);
    if (!appointmentId.success || (cursor && !cursor.success)) {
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
        const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE
        `;
        if (!calendar) return { status: "not-found" as const };
        const [appointment] = await tx.$queryRaw<
          Array<{ version: number; visibility: string }>
        >`
          SELECT version, visibility FROM timed_appointments WHERE id = ${appointmentId.data}::uuid
            AND owner_id = ${actor.userId}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL AND completed_at IS NULL FOR SHARE
        `;
        if (!appointment) return { status: "not-found" as const };
        const cursorId = cursor?.success ? cursor.data : null;
        if (cursorId) {
          const [anchor] = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM appointment_assignments WHERE id = ${cursorId}::uuid
              AND owner_id = ${actor.userId}::uuid AND appointment_id = ${appointmentId.data}::uuid
          `;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{ id: string; assignee_id: string }>
        >`
          SELECT x.id, x.assignee_id FROM appointment_assignments x
          JOIN owner_assistant_links l ON l.owner_id = x.owner_id AND l.assistant_id = x.assignee_id
          WHERE x.owner_id = ${actor.userId}::uuid AND x.appointment_id = ${appointmentId.data}::uuid
            AND x.assignee_id <> ${actor.userId}::uuid AND x.removed_at IS NULL AND x.completed_at IS NULL
            AND l.status = 'ACTIVE' AND l.revision = x.link_revision AND ${appointment.visibility} = 'SHARED' AND EXISTS (SELECT 1 FROM timed_appointments a WHERE a.id = x.appointment_id AND agenda_viewer_allowed(a.viewer_links, a.owner_id, x.assignee_id))
            AND (${cursorId}::uuid IS NULL OR x.id > ${cursorId}::uuid)
          ORDER BY x.id LIMIT 51 FOR SHARE OF x, l
        `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, 50);
        return {
          status: "ok" as const,
          ownerId: actor.userId,
          revision: appointment.version,
          items: page.map((row) => ({
            id: row.id,
            assigneeId: row.assignee_id,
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
        ownerId: result.ownerId,
        revision: result.revision,
        items: result.items,
        nextCursor: result.nextCursor,
      });
    } catch {
      response.status(503).end();
    }
  };
  for (const path of [
    "/appointment/:id/recipients",
    "/appointment/:id/recipients/page/:cursor",
  ]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(protectAuthRequest(origin, "GET"), recipients);
  }
  const list: RequestHandler = async (request, response) => {
    const appointmentId = z.uuid().safeParse(request.params.id);
    const cursor =
      request.params.cursor === undefined
        ? null
        : z.uuid().safeParse(request.params.cursor);
    if (!appointmentId.success || (cursor !== null && !cursor.success)) {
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
        const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE
        `;
        if (!calendar) return { status: "not-found" as const };
        const [appointment] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM timed_appointments WHERE id = ${appointmentId.data}::uuid
            AND owner_id = ${actor.userId}::uuid AND deleted_at IS NULL FOR UPDATE
        `;
        if (!appointment) return { status: "not-found" as const };
        const cursorId = cursor?.success ? cursor.data : null;
        if (cursorId) {
          const [ownedCursor] = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM scheduled_reminders WHERE id = ${cursorId}::uuid
              AND owner_id = ${actor.userId}::uuid AND appointment_id = ${appointment.id}::uuid
          `;
          if (!ownedCursor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            recipient_id: string;
            due_at: Date;
            revision: number;
            processed_at: Date | null;
          }>
        >`
          SELECT id, recipient_id, due_at, revision, processed_at FROM scheduled_reminders
          WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${appointment.id}::uuid
            AND cancelled_at IS NULL AND (${cursorId}::uuid IS NULL OR id > ${cursorId}::uuid)
          ORDER BY id LIMIT 51
        `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const items = rows.slice(0, 50);
        return {
          status: "ok" as const,
          items: items.map((row) => ({
            id: row.id,
            recipientId: row.recipient_id,
            dueAt: row.due_at,
            revision: row.revision,
            processedAt: row.processed_at,
          })),
          nextCursor: rows.length > 50 ? items[items.length - 1].id : null,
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
      if (result.status === "not-found") {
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
  for (const path of ["/appointment/:id", "/appointment/:id/page/:cursor"]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(protectAuthRequest(origin, "GET"), list);
  }
  const history: RequestHandler = async (request, response) => {
    const appointmentId = z.uuid().safeParse(request.params.id);
    const cursor =
      request.params.cursor === undefined
        ? null
        : z.uuid().safeParse(request.params.cursor);
    if (!appointmentId.success || (cursor && !cursor.success)) {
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
        const [appointment] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM timed_appointments WHERE id = ${appointmentId.data}::uuid AND owner_id = ${actor.userId}::uuid AND deleted_at IS NULL FOR SHARE
        `;
        if (!appointment) return { status: "not-found" as const };
        const anchor = cursor?.success ? cursor.data : null;
        if (anchor) {
          const [row] = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM scheduled_reminders WHERE id = ${anchor}::uuid AND owner_id = ${actor.userId}::uuid
              AND appointment_id = ${appointment.id}::uuid AND cancelled_at IS NOT NULL
          `;
          if (!row) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            recipient_id: string;
            due_at: Date;
            revision: number;
            cancelled_at: Date;
            processed_at: Date | null;
          }>
        >`
          SELECT id, recipient_id, due_at, revision, cancelled_at, processed_at FROM scheduled_reminders
          WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${appointment.id}::uuid AND cancelled_at IS NOT NULL
            AND (${anchor}::uuid IS NULL OR id > ${anchor}::uuid) ORDER BY id LIMIT 51 FOR SHARE
        `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, 50);
        return {
          status: "ok" as const,
          items: page.map((row) => ({
            id: row.id,
            recipientId: row.recipient_id,
            dueAt: row.due_at,
            revision: row.revision,
            cancelledAt: row.cancelled_at,
            processedAt: row.processed_at,
          })),
          nextCursor: rows.length > 50 ? page[page.length - 1].id : null,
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
      if (result.status === "not-found") {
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
    "/appointment/:id/history",
    "/appointment/:id/history/page/:cursor",
  ]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(protectAuthRequest(origin, "GET"), history);
  }
  router
    .route("/appointment/:id/pending-assignment-confirmations")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await listAssignmentReminderConfirmations(
          prisma,
          token,
          request.params.id,
          clock,
        );
        if (result.status === "invalid") {
          response.status(400).end();
          return;
        }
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
          revision: result.revision,
          items: result.items,
        });
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/confirm-assignment")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      protectAuthRequest(origin, "POST"),
      readAuthJson,
      async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const result = await confirmAssignmentReminders(
            prisma,
            token,
            request.body,
            clock,
          );
          if (result.status === "created" || result.status === "replayed") {
            sendAuthJson(response, 200, {
              status:
                result.mode === "NONE"
                  ? "without-reminders"
                  : result.mode === "KEEP"
                    ? "preserved"
                    : "scheduled",
            });
            return;
          }
          if (result.status === "invalid") {
            response.status(400).end();
            return;
          }
          if (result.status === "unauthorized") {
            response.status(401).end();
            return;
          }
          if (result.status === "not-found") {
            response.status(404).end();
            return;
          }
          if (result.status === "version-conflict") {
            response.status(412).end();
            return;
          }
          if (
            result.status === "already-configured" ||
            result.status === "idempotency-conflict" ||
            result.status === "too-many"
          ) {
            sendAuthJson(response, 409, {
              code:
                result.status === "too-many"
                  ? "REMINDER_LIMIT"
                  : result.status === "already-configured"
                    ? "ALREADY_CONFIGURED"
                    : "IDEMPOTENCY_CONFLICT",
            });
            return;
          }
          response.status(503).end();
        } catch {
          response.status(503).end();
        }
      },
    );
  router
    .route("/initial")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      protectAuthRequest(origin, "POST"),
      readAuthJson,
      async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const result = await createInitialReminderBatch(
            prisma,
            token,
            request.body,
            clock,
          );
          if (result.status === "created" || result.status === "replayed") {
            sendAuthJson(response, 200, { status: "scheduled" });
            return;
          }
          if (result.status === "invalid") {
            response.status(400).end();
            return;
          }
          if (result.status === "unauthorized") {
            response.status(401).end();
            return;
          }
          if (result.status === "not-found") {
            response.status(404).end();
            return;
          }
          if (result.status === "version-conflict") {
            response.status(412).end();
            return;
          }
          if (result.status === "already-configured") {
            sendAuthJson(response, 409, { code: "ALREADY_CONFIGURED" });
            return;
          }
          if (
            result.status === "too-many" ||
            result.status === "idempotency-conflict"
          ) {
            sendAuthJson(response, 409, {
              code:
                result.status === "too-many"
                  ? "REMINDER_LIMIT"
                  : "IDEMPOTENCY_CONFLICT",
            });
            return;
          }
          response.status(503).end();
        } catch {
          response.status(503).end();
        }
      },
    );
  router
    .route("/civil/appointment/:appointmentId")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await listCivilReminders(
          prisma,
          token,
          request.params.appointmentId,
          clock,
        );
        if (result.status === "ok")
          sendAuthJson(response, 200, { items: result.items });
        else
          response
            .status(
              result.status === "invalid"
                ? 400
                : result.status === "unauthorized"
                  ? 401
                  : 404,
            )
            .end();
      } catch {
        response.status(503).end();
      }
    });
  for (const action of [
    "create",
    "cancel",
    "civil/create",
    "civil/cancel",
  ] as const) {
    const execute: RequestHandler = async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result =
          action === "civil/create" || action === "civil/cancel"
            ? await changeCivilReminders(
                prisma,
                token,
                action === "civil/create" ? "create" : "cancel",
                request.body,
                clock,
              )
            : action === "create"
              ? await createConfirmedReminders(
                  prisma,
                  token,
                  request.body,
                  clock,
                )
              : await cancelOwnedReminder(prisma, token, request.body, clock);
        switch (result.status) {
          case "created":
          case "replayed":
            sendAuthJson(response, 200, { status: "scheduled" });
            return;
          case "expired":
          case "state-conflict":
            sendAuthJson(response, 409, {
              code:
                result.status === "expired"
                  ? "REMINDER_EXPIRED"
                  : "STATE_CONFLICT",
            });
            return;
          case "cancelled":
            response.status(204).end();
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "too-many":
            sendAuthJson(response, 409, { code: "REMINDER_LIMIT" });
            return;
          case "already-configured":
            sendAuthJson(response, 409, { code: "ALREADY_CONFIGURED" });
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      } catch {
        response.status(503).end();
      }
    };
    router
      .route(`/${action}`)
      .options(handleAuthPreflight(origin, "POST"))
      .post(protectAuthRequest(origin, "POST"), readAuthJson, execute);
  }
  return router;
}
