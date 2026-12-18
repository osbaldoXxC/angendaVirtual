import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { createInternalNotificationsRouter } from "../../../backend/src/internal-notifications-http.js";
import { issueAuthenticatedSession } from "../../../backend/src/session-tokens.js";

const requireBackend = createRequire(
  new URL("../../../backend/package.json", import.meta.url),
);
const { PrismaPg } = requireBackend(
  "@prisma/adapter-pg",
) as typeof import("@prisma/adapter-pg");
const { PrismaClient } = requireBackend(
  "@prisma/client",
) as typeof import("@prisma/client");
const express = requireBackend("express") as typeof import("express");

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "rechecks shared notification detail after link and session revocation",
  async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (
      process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
      url.hostname !== "127.0.0.1" ||
      url.pathname !== "/agenda_test" ||
      url.port !== "55497" ||
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !["", "?schema=public"].includes(url.search)
    )
      throw new Error(
        "Requires the isolated synthetic agenda_test on port 55497",
      );
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url.toString() }),
    });
    const ownerId = randomUUID(),
      assistantId = randomUUID(),
      calendarId = randomUUID();
    const appointmentId = randomUUID(),
      assignmentId = randomUUID(),
      notificationId = randomUUID();
    const createdAt = new Date("2026-12-17T12:00:00Z");
    const clock = () => new Date("2026-12-17T12:01:00Z");
    const users = { in: [ownerId, assistantId] };
    const app = express();
    app.use(
      "/api/v1/notifications",
      createInternalNotificationsRouter({
        prisma: db,
        clock,
        channel: { kind: "web", origin: "https://agenda.test" },
      }),
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      await db.user.create({
        data: { id: ownerId, calendar: { create: { id: calendarId } } },
      });
      await db.user.create({ data: { id: assistantId } });
      await db.ownerAssistantLink.create({
        data: {
          id: randomUUID(),
          ownerId,
          assistantId,
          status: "ACTIVE",
          revision: 1,
        },
      });
      await db.timedAppointment.create({
        data: {
          id: appointmentId,
          ownerId,
          calendarId,
          title: "Cita ficticia",
          reason: "Prueba",
          place: "Local",
          modality: "VIRTUAL",
          priority: "NORMAL",
          visibility: "SHARED",
          timeZone: "UTC",
          startsAt: new Date("2026-12-17T13:00:00Z"),
          createdAt,
        },
      });
      await db.appointmentAssignment.create({
        data: {
          id: assignmentId,
          ownerId,
          appointmentId,
          assigneeId: assistantId,
          linkRevision: 1,
          createdAt,
          acknowledgments: { create: { revision: 1, createdAt } },
        },
      });
      await db.internalNotification.create({
        data: {
          id: notificationId,
          recipientId: assistantId,
          assignmentId,
          kind: "ASSIGNMENT_CREATED",
          createdAt,
        },
      });
      const session = await db.$transaction((tx) =>
        issueAuthenticatedSession(tx, assistantId, null, createdAt),
      );
      if (session.status !== "issued")
        throw new Error("Synthetic session not issued");
      const address = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${address.port}/api/v1/notifications`;
      const headers = {
        Origin: "https://agenda.test",
        Cookie: `__Host-agenda_access=${session.accessToken}`,
      };
      const read = () =>
        fetch(`${base}/${notificationId}/assigned-appointment`, { headers });
      let response = await read();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id: appointmentId,
        title: "Cita ficticia",
      });
      await db.ownerAssistantLink.updateMany({
        where: { ownerId, assistantId },
        data: { status: "REVOKED", revision: 2 },
      });
      response = await read();
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("Cita ficticia");
      await db.authSession.update({
        where: { id: session.sessionId },
        data: { revokedAt: clock() },
      });
      response = await fetch(base + "/", { headers });
      expect(response.status).toBe(401);
      expect(await response.text()).not.toContain(notificationId);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.internalNotification.deleteMany({
        where: { id: notificationId },
      });
      await db.appointmentAcknowledgment.deleteMany({
        where: { assignmentId },
      });
      await db.appointmentAssignment.deleteMany({
        where: { id: assignmentId },
      });
      await db.timedAppointment.deleteMany({ where: { id: appointmentId } });
      await db.ownerAssistantLink.deleteMany({ where: { ownerId } });
      await db.refreshToken.deleteMany({
        where: { session: { userId: users } },
      });
      await db.authSession.deleteMany({ where: { userId: users } });
      await db.calendar.deleteMany({ where: { id: calendarId } });
      await db.user.deleteMany({ where: { id: users } });
      await db.$disconnect();
    }
  },
  30_000,
);
