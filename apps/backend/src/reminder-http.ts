import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { getAuthWebOrigin, handleAuthPreflight, protectAuthRequest, readAuthJson, sendAuthJson, type AuthHttpChannel } from "./auth-http-boundary.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import { cancelOwnedReminder, createConfirmedReminders } from "./reminder-service.js";
import { authenticateAccessToken } from "./session-tokens.js";

/** Mount before generic JSON parsers. Creating reminders does not send mail or
 * push; delivery remains disabled until its safety conditions are satisfied. */
export function createReminderRouter({ prisma, clock, channel }: { prisma: PrismaClient; clock: () => Date; channel: AuthHttpChannel }) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel);
  const list: RequestHandler = async (request, response) => {
    const appointmentId = z.uuid().safeParse(request.params.id);
    const cursor = request.params.cursor === undefined ? null : z.uuid().safeParse(request.params.cursor);
    if (!appointmentId.success || (cursor !== null && !cursor.success)) { response.status(400).end(); return; }
    const token = readAppointmentAccessToken(request, channel);
    if (!token) { response.status(401).end(); return; }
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
        const rows = await tx.$queryRaw<Array<{ id: string; recipient_id: string; due_at: Date; revision: number; processed_at: Date | null }>>`
          SELECT id, recipient_id, due_at, revision, processed_at FROM scheduled_reminders
          WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${appointment.id}::uuid
            AND cancelled_at IS NULL AND (${cursorId}::uuid IS NULL OR id > ${cursorId}::uuid)
          ORDER BY id LIMIT 51
        `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId) return { status: "unauthorized" as const };
        const items = rows.slice(0, 50);
        return { status: "ok" as const, items: items.map((row) => ({ id: row.id, recipientId: row.recipient_id,
          dueAt: row.due_at, revision: row.revision, processedAt: row.processed_at })),
          nextCursor: rows.length > 50 ? items[items.length - 1].id : null };
      });
      if (result.status === "unauthorized") { response.status(401).end(); return; }
      if (result.status === "invalid") { response.status(400).end(); return; }
      if (result.status === "not-found") { response.status(404).end(); return; }
      sendAuthJson(response, 200, { items: result.items, nextCursor: result.nextCursor });
    } catch { response.status(503).end(); }
  };
  for (const path of ["/appointment/:id", "/appointment/:id/page/:cursor"]) {
    router.route(path).options(handleAuthPreflight(origin, "GET"))
      .get(protectAuthRequest(origin, "GET"), list);
  }
  for (const action of ["create", "cancel"] as const) {
    const execute: RequestHandler = async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) { response.status(401).end(); return; }
      try {
        const result = action === "create"
          ? await createConfirmedReminders(prisma, token, request.body, clock)
          : await cancelOwnedReminder(prisma, token, request.body, clock);
        switch (result.status) {
          case "created": sendAuthJson(response, 200, { status: "scheduled" }); return;
          case "cancelled": response.status(204).end(); return;
          case "invalid": response.status(400).end(); return;
          case "unauthorized": response.status(401).end(); return;
          case "not-found": response.status(404).end(); return;
          case "version-conflict": response.status(412).end(); return;
          case "too-many": sendAuthJson(response, 409, { code: "REMINDER_LIMIT" }); return;
          case "unavailable": response.status(503).end(); return;
        }
      } catch { response.status(503).end(); }
    };
    router.route(`/${action}`).options(handleAuthPreflight(origin, "POST"))
      .post(protectAuthRequest(origin, "POST"), readAuthJson, execute);
  }
  return router;
}
