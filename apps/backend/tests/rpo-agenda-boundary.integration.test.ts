import { randomUUID } from "node:crypto";
import { once } from "node:events";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import express from "express";
import { afterAll, describe, expect, it } from "vitest";
import {
  issueAuthenticatedSession,
  revokeOwnedSession,
} from "../src/session-tokens.js";
import { createTimedAppointmentRouter } from "../src/timed-appointment-http.js";
import { createOwnedTimedAppointment } from "../src/timed-appointment-service.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("Synthetic database consent and DATABASE_URL are required");
}
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test") {
  throw new Error("RPO tests require the isolated local agenda_test database");
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const userIds: string[] = [];
const sessionIds: string[] = [];
const issuedAt = new Date("2026-12-15T18:00:00.000Z");
const now = new Date(issuedAt.getTime() + 60_000);
const startsAt = new Date(issuedAt.getTime() + 86_400_000);
const clock = () => now;
const origin = "https://agenda.example.invalid";

afterAll(async () => {
  const users = { in: userIds };
  const sessions = { in: sessionIds };
  try {
    await prisma.reminderOutbox.deleteMany({
      where: { reminder: { ownerId: users } },
    });
    await prisma.scheduledReminder.deleteMany({ where: { ownerId: users } });
    await prisma.timedAppointmentAudit.deleteMany({
      where: { ownerId: users },
    });
    await prisma.timedAppointmentRequest.deleteMany({
      where: { ownerId: users },
    });
    await prisma.timedAppointment.deleteMany({ where: { ownerId: users } });
    await prisma.refreshToken.deleteMany({ where: { sessionId: sessions } });
    await prisma.authSession.deleteMany({ where: { id: sessions } });
    await prisma.calendar.deleteMany({ where: { ownerId: users } });
    await prisma.user.deleteMany({ where: { id: users } });
  } finally {
    await prisma.$disconnect();
  }
});

async function createOwner() {
  const userId = randomUUID();
  const calendarId = randomUUID();
  await prisma.user.create({
    data: { id: userId, calendar: { create: { id: calendarId } } },
  });
  userIds.push(userId);
  const session = await prisma.$transaction((tx) =>
    issueAuthenticatedSession(tx, userId, null, issuedAt),
  );
  if (session.status !== "issued") throw new Error("Missing synthetic session");
  sessionIds.push(session.sessionId);
  return { userId, calendarId, session };
}

const sample = {
  title: "Cita ficticia",
  reason: "Motivo de prueba",
  place: "Lugar ficticio",
  modality: "VIRTUAL" as const,
  visibility: "PRIVATE" as const,
  priority: "NORMAL" as const,
  timeZone: "America/Mexico_City",
};

describe("RPO guard at the agenda boundary", () => {
  it("denies creation without an appointment, receipt, audit or reminder", async () => {
    const owner = await createOwner();
    const requestKey = randomUUID();
    const before = await prisma.authSession.findUniqueOrThrow({
      where: { id: owner.session.sessionId },
    });
    await expect(
      createOwnedTimedAppointment(
        prisma,
        owner.session.accessToken,
        {
          ...sample,
          calendarId: owner.calendarId,
          requestKey,
          startsAt: "2026-12-16T12:00:00-06:00",
        },
        clock,
      ),
    ).resolves.toEqual({ status: "unavailable" });

    const ownerId = owner.userId;
    await expect(
      prisma.timedAppointment.count({ where: { ownerId } }),
    ).resolves.toBe(0);
    await expect(
      prisma.timedAppointmentRequest.count({ where: { ownerId, requestKey } }),
    ).resolves.toBe(0);
    await expect(
      prisma.timedAppointmentAudit.count({ where: { ownerId } }),
    ).resolves.toBe(0);
    await expect(
      prisma.scheduledReminder.count({ where: { ownerId } }),
    ).resolves.toBe(0);
    await expect(
      prisma.reminderOutbox.count({ where: { reminder: { ownerId } } }),
    ).resolves.toBe(0);
    const after = await prisma.authSession.findUniqueOrThrow({
      where: { id: owner.session.sessionId },
    });
    expect(after.expiresAt).toEqual(before.expiresAt);
    expect(after.accessExpiresAt).toEqual(before.accessExpiresAt);
    expect(after.revokedAt).toBeNull();
  });

  it("revalidates authorization before returning a matching 304", async () => {
    const owner = await createOwner();
    const outsider = await createOwner();
    const appointment = await prisma.timedAppointment.create({
      data: {
        ...sample,
        id: randomUUID(),
        ownerId: owner.userId,
        calendarId: owner.calendarId,
        startsAt,
        createdAt: issuedAt,
      },
    });
    const app = express();
    app.use(
      createTimedAppointmentRouter({
        prisma,
        clock,
        channel: { kind: "web", origin },
      }),
    );
    const server = app.listen(0, "127.0.0.1");

    try {
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Expected a loopback listener");
      const resource =
        "http://127.0.0.1:" + address.port + "/" + appointment.id;
      const request = (token: string, etag?: string) =>
        fetch(resource, {
          headers: {
            Origin: origin,
            Cookie: "__Host-agenda_access=" + token,
            ...(etag ? { "If-None-Match": etag } : {}),
          },
        });
      const initial = await request(owner.session.accessToken);
      expect(initial.status).toBe(200);
      expect((await initial.json()).id).toBe(appointment.id);
      const etag = initial.headers.get("etag");
      if (!etag)
        throw new Error("Expected a validator for the owned representation");

      const unchanged = await request(owner.session.accessToken, etag);
      expect(unchanged.status).toBe(304);
      expect(await unchanged.text()).toBe("");

      const foreign = await request(outsider.session.accessToken, etag);
      expect(foreign.status).toBe(404);
      expect(await foreign.text()).toBe("");

      await prisma.$transaction((tx) =>
        revokeOwnedSession(tx, owner.userId, owner.session.sessionId, now),
      );
      const revoked = await request(owner.session.accessToken, etag);
      expect(revoked.status).toBe(401);
      expect(await revoked.text()).toBe("");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
