import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import express from "express";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createReminderRouter } from "../src/reminder-http.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (
  !url ||
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/agenda_test"
) {
  throw new Error("Requires explicit consent and local synthetic agenda_test");
}
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const ownerId = randomUUID();
const assistantId = randomUUID();
const calendarId = randomUUID();
const linkId = randomUUID();
const users = { in: [ownerId, assistantId] };
const now = new Date("2026-12-17T12:00:00Z");
const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
const createdAt = at(-60);
const origin = "https://agenda.example.invalid";
const received = "/received/owner/" + ownerId;
const app = express();
app.use(
  createReminderRouter({
    prisma,
    clock: () => now,
    channel: { kind: "web", origin },
  }),
);
let server: ReturnType<typeof app.listen>;
let base: string;
let owner: string;
let assistant: string;

async function session(userId: string) {
  const result = await prisma.$transaction((tx) =>
    issueAuthenticatedSession(tx, userId, null, createdAt),
  );
  if (result.status !== "issued") throw new Error("Synthetic session required");
  return result.accessToken;
}

beforeAll(async () => {
  await prisma.user.create({
    data: { id: ownerId, calendar: { create: { id: calendarId } } },
  });
  await prisma.user.create({ data: { id: assistantId } });
  owner = await session(ownerId);
  assistant = await session(assistantId);
  await prisma.ownerAssistantLink.create({
    data: { id: linkId, ownerId, assistantId, status: "ACTIVE", revision: 1 },
  });
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Expected a local port");
  base = "http://127.0.0.1:" + address.port;
});

afterAll(async () => {
  server?.close();
  try {
    await prisma.reminderOutbox.deleteMany({
      where: { reminder: { ownerId } },
    });
    await prisma.scheduledReminder.deleteMany({ where: { ownerId } });
    await prisma.assignmentReminderConfirmation.deleteMany({
      where: { ownerId },
    });
    await prisma.appointmentAssignment.deleteMany({ where: { ownerId } });
    await prisma.timedAppointment.deleteMany({ where: { ownerId } });
    await prisma.ownerAssistantLink.deleteMany({ where: { id: linkId } });
    await prisma.refreshToken.deleteMany({
      where: { session: { userId: users } },
    });
    await prisma.authSession.deleteMany({ where: { userId: users } });
    await prisma.calendar.deleteMany({ where: { ownerId } });
    await prisma.user.deleteMany({ where: { id: users } });
  } finally {
    await prisma.$disconnect();
  }
});

async function appointment() {
  const id = randomUUID();
  await prisma.timedAppointment.create({
    data: {
      id,
      ownerId,
      calendarId,
      title: "Cita ficticia",
      reason: "Prueba",
      place: "Local",
      modality: "VIRTUAL",
      priority: "NORMAL",
      visibility: "SHARED",
      timeZone: "UTC",
      startsAt: at(3600),
      createdAt,
    },
  });
  return id;
}
async function reminder(
  appointmentId: string,
  recipientId: string,
  seconds: number,
  options: {
    confirmedAt?: Date | null;
    revision?: number;
    attempted?: boolean;
    cancelled?: boolean;
    missing?: boolean;
    dispatched?: boolean;
  } = {},
) {
  const id = randomUUID();
  await prisma.scheduledReminder.create({
    data: {
      id,
      ownerId,
      appointmentId,
      recipientId,
      revision: options.revision ?? 1,
      dueAt: at(seconds),
      createdAt,
      confirmedAt:
        options.confirmedAt === undefined ? createdAt : options.confirmedAt,
      outbox: options.missing
        ? undefined
        : {
            create: {
              id: randomUUID(),
              createdAt,
              cancelledAt: options.cancelled ? now : null,
              deliveryAttemptedAt: options.attempted ? now : null,
              dispatchedAt: options.dispatched ? now : null,
            },
          },
    },
  });
  return id;
}
function request(token: string, path: string) {
  return fetch(base + path, {
    headers: { Origin: origin, Cookie: "__Host-agenda_access=" + token },
  });
}
async function page(token: string, path: string) {
  const response = await request(token, path);
  expect(response.status).toBe(200);
  return (await response.json()) as {
    items: { id: string }[];
    nextCursor: string | null;
  };
}

it("paginates only current confirmed work, preserving excluded rows and cursor ownership", async () => {
  const id = await appointment();
  await reminder(id, ownerId, -1);
  await reminder(id, ownerId, 0);
  await reminder(id, ownerId, 3600);
  await reminder(id, ownerId, 3601);
  await reminder(id, ownerId, 5, { attempted: true });
  await reminder(id, ownerId, 6, { cancelled: true });
  await reminder(id, ownerId, 7, { dispatched: true });
  await reminder(id, ownerId, 8, { missing: true });
  await reminder(id, ownerId, 9, { confirmedAt: null });
  await reminder(id, ownerId, 10, { confirmedAt: at(1) });
  await reminder(id, ownerId, 11, { revision: 2 });
  const expected: string[] = [];
  for (let i = 0; i < 51; i++)
    expected.push(await reminder(id, ownerId, 100 + i));
  expected.sort();
  const first = await page(owner, "/mine");
  expect(first.items[0]).toMatchObject({
    title: "Cita ficticia",
    startsAt: at(3600).toISOString(),
  });
  expect(first.items.map((row) => row.id)).toEqual(expected.slice(0, 50));
  expect(first.nextCursor).toBe(expected[49]);
  const path = "/mine/page/" + first.nextCursor;
  expect((await request(assistant, path)).status).toBe(400);
  const last = await page(owner, path);
  expect(last.items.map((row) => row.id)).toEqual(expected.slice(50));
  expect(last.nextCursor).toBeNull();
  expect(
    await prisma.scheduledReminder.count({
      where: { appointmentId: id, processedAt: null },
    }),
  ).toBe(62);
}, 30000);

it("rechecks owner confirmation, assignment and live link on received reminders", async () => {
  const appointmentId = await appointment();
  const id = randomUUID();
  await prisma.appointmentAssignment.create({
    data: {
      id,
      ownerId,
      appointmentId,
      assigneeId: assistantId,
      createdAt,
      linkRevision: 1,
    },
  });
  const visible = await reminder(appointmentId, assistantId, 1);
  await reminder(appointmentId, assistantId, 0);
  await reminder(appointmentId, assistantId, 2, { attempted: true });
  await prisma.assignmentReminderConfirmation.create({
    data: { assignmentId: id, ownerId, appointmentId, createdAt },
  });
  expect((await page(assistant, received)).items).toEqual([]);
  await prisma.assignmentReminderConfirmation.update({
    where: { assignmentId: id },
    data: {
      confirmedAt: now,
      decision: "KEEP",
      requestKey: randomUUID(),
      payloadDigest: "a".repeat(64),
      observedReminders: [visible],
    },
  });
  expect((await page(assistant, received)).items[0]).toMatchObject({
    title: "Cita ficticia",
    startsAt: at(3600).toISOString(),
  });
  expect((await page(assistant, received)).items.map((row) => row.id)).toEqual([
    visible,
  ]);
  await prisma.appointmentAssignment.update({
    where: { id },
    data: { removedAt: now },
  });
  expect((await page(assistant, received)).items).toEqual([]);
  await prisma.ownerAssistantLink.update({
    where: { id: linkId },
    data: { status: "REVOKED", revision: 2 },
  });
  expect((await request(assistant, received)).status).toBe(404);
});
