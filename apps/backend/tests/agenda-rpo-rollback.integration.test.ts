import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import express from "express";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { changeAppointmentDeletion } from "../src/appointment-soft-delete.js";
import {
  createCategory,
  mutateCategory,
  setTimedAppointmentCategories,
} from "../src/categories.js";
import { createOwnedCivilAppointment } from "../src/civil-appointment-service.js";
import { correctPastCivil } from "../src/civil-historical-correction.js";
import { mutateCustomModality } from "../src/custom-modalities.js";
import { correctCompletedAppointment } from "../src/historical-correction.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { createTimedAppointmentRouter } from "../src/timed-appointment-http.js";
import { mutateOwnedTimedAppointment } from "../src/timed-appointment-mutation.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("Synthetic database consent and DATABASE_URL are required");
}
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test") {
  throw new Error("Integration tests require isolated local agenda_test");
}
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const ownerId = randomUUID();
const calendarId = randomUUID();
const appointmentId = randomUUID();
const civilAppointmentId = randomUUID();
const categoryId = randomUUID();
const issuedAt = new Date("2026-12-15T18:00:00Z");
const now = new Date("2026-12-15T18:01:00Z");
const startsAt = new Date("2026-12-16T18:00:00Z");
const clock = () => now;
const origin = "https://agenda.example.invalid";
let sessionId: string;
let token: string;

const appointment = {
  title: "Cita ficticia",
  reason: "Motivo de prueba",
  place: "Lugar ficticio",
  modality: "VIRTUAL",
  priority: "NORMAL",
  visibility: "PRIVATE",
};
const confirmed = () => ({
  requestKey: randomUUID(),
  baseVersion: 1,
  confirmed: true,
});
const correction = () => ({
  ...confirmed(),
  baseHistoricalRevision: 0,
  title: "Título corregido",
  reason: "Motivo de prueba",
  place: "Lugar ficticio",
  justification: "Corrección ficticia autorizada",
});

beforeAll(async () => {
  await prisma.user.create({
    data: { id: ownerId, calendar: { create: { id: calendarId } } },
  });
  const session = await prisma.$transaction((tx) =>
    issueAuthenticatedSession(tx, ownerId, null, issuedAt),
  );
  if (session.status !== "issued") throw new Error("Missing synthetic session");
  sessionId = session.sessionId;
  token = session.accessToken;
  await prisma.timedAppointment.create({
    data: {
      ...appointment,
      id: appointmentId,
      ownerId,
      calendarId,
      timeZone: "UTC",
      startsAt,
      createdAt: issuedAt,
    },
  });
  await prisma.civilAppointment.create({
    data: {
      ...appointment,
      id: civilAppointmentId,
      ownerId,
      calendarId,
      temporalType: "DATE_ONLY",
      startDate: new Date("2026-12-12T00:00:00Z"),
      createdAt: issuedAt,
    },
  });
  await prisma.category.create({
    data: {
      id: categoryId,
      ownerId,
      name: "Categoría ficticia",
      color: "#000000",
      createdAt: issuedAt,
    },
  });
});

beforeEach(async () => {
  await prisma.authSession.update({
    where: { id: sessionId },
    data: { lastActivityAt: issuedAt },
  });
});

afterAll(async () => {
  try {
    await prisma.refreshToken.deleteMany({
      where: { session: { userId: ownerId } },
    });
    await prisma.authSession.deleteMany({ where: { userId: ownerId } });
    await prisma.timedAppointment.deleteMany({ where: { ownerId } });
    await prisma.civilAppointment.deleteMany({ where: { ownerId } });
    await prisma.category.deleteMany({ where: { ownerId } });
    await prisma.calendar.deleteMany({ where: { ownerId } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
  } finally {
    await prisma.$disconnect();
  }
});

async function activity() {
  const session = await prisma.authSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { lastActivityAt: true },
  });
  return session.lastActivityAt;
}

it.each([
  [
    "civil creation",
    () =>
      createOwnedCivilAppointment(
        prisma,
        token,
        {
          ...appointment,
          calendarId,
          requestKey: randomUUID(),
          type: "DATE_ONLY",
          startDate: "2026-12-17",
        },
        clock,
      ),
  ],
  [
    "cancellation",
    () =>
      mutateOwnedTimedAppointment(
        prisma,
        token,
        appointmentId,
        "CANCEL",
        confirmed(),
        clock,
      ),
  ],
  [
    "deletion",
    () =>
      changeAppointmentDeletion(
        prisma,
        token,
        appointmentId,
        "DELETE",
        confirmed(),
        clock,
      ),
  ],
  [
    "restoration",
    () =>
      changeAppointmentDeletion(
        prisma,
        token,
        appointmentId,
        "RESTORE",
        confirmed(),
        clock,
      ),
  ],
  [
    "category creation",
    () =>
      createCategory(
        prisma,
        token,
        {
          requestKey: randomUUID(),
          name: "Nueva categoría ficticia",
          color: "#000000",
        },
        clock,
      ),
  ],
  [
    "category retirement",
    () =>
      mutateCategory(prisma, token, categoryId, "RETIRE", confirmed(), clock),
  ],
  [
    "category assignment",
    () =>
      setTimedAppointmentCategories(
        prisma,
        token,
        appointmentId,
        {
          requestKey: randomUUID(),
          baseVersion: 1,
          categoryIds: [categoryId],
        },
        clock,
      ),
  ],
  [
    "custom modality creation",
    () =>
      mutateCustomModality(
        prisma,
        token,
        null,
        null,
        "CREATE",
        {
          requestKey: randomUUID(),
          name: "Modalidad ficticia",
        },
        clock,
      ),
  ],
  [
    "timed history correction",
    () =>
      correctCompletedAppointment(
        prisma,
        token,
        appointmentId,
        correction(),
        clock,
      ),
  ],
  [
    "civil history correction",
    () =>
      correctPastCivil(prisma, token, civilAppointmentId, correction(), clock),
  ],
] as const)(
  "rolls back session activity when RPO denies %s",
  async (_name, mutate) => {
    expect(await mutate()).toEqual({ status: "unavailable" });
    expect(await activity()).toEqual(issuedAt);
  },
);

it("preserves the creation response and rolls back session activity", async () => {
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
      throw new Error("Expected loopback listener");
    const base = "http://127.0.0.1:" + address.port;
    const sessionHeaders = {
      Origin: origin,
      Cookie: "__Host-agenda_access=" + token,
    };
    const response = await fetch(base, {
      method: "POST",
      headers: {
        ...sessionHeaders,
        "X-Agenda-CSRF": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...appointment,
        calendarId,
        requestKey: randomUUID(),
        startsAt: startsAt.toISOString(),
        timeZone: "UTC",
      }),
    });
    expect(response.status).toBe(503);
    expect(await response.text()).toBe("");
    expect(await activity()).toEqual(issuedAt);

    const existing = await fetch(base + "/" + appointmentId, {
      headers: sessionHeaders,
    });
    expect(existing.status).toBe(200);
    expect(await existing.json()).toMatchObject({
      id: appointmentId,
      version: 1,
    });
    expect(await activity()).toEqual(now);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
