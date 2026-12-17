import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createAgendaReader } from "../src/cache/redis-adapter.js";
import {
  authenticateAccessToken,
  issueAuthenticatedSession,
  revokeOwnedSession,
} from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (
  !url ||
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/agenda_test"
)
  throw new Error("Requires a synthetic local agenda_test database");

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const ownerId = randomUUID(),
  calendarId = randomUUID(),
  appointmentId = randomUUID();
const issued = new Date("2026-12-17T12:00:00Z");
const clock = () => new Date(issued.getTime() + 60000);
const limits = { timeoutMs: 5000, maxBytes: 256 };

beforeAll(async () => {
  await db.user.create({
    data: { id: ownerId, calendar: { create: { id: calendarId } } },
  });
  await db.timedAppointment.create({
    data: {
      id: appointmentId,
      ownerId,
      calendarId,
      createdAt: issued,
      startsAt: new Date("2026-12-18T12:00:00Z"),
      timeZone: "UTC",
      title: "Fixture",
      reason: "Test",
      place: "Local",
      modality: "VIRTUAL",
      priority: "NORMAL",
      visibility: "PRIVATE",
    },
  });
});
afterAll(async () => {
  try {
    await db.timedAppointment.deleteMany({
      where: { id: appointmentId, ownerId },
    });
    await db.refreshToken.deleteMany({
      where: { session: { userId: ownerId } },
    });
    await db.authSession.deleteMany({ where: { userId: ownerId } });
    await db.calendar.deleteMany({ where: { id: calendarId, ownerId } });
    await db.user.deleteMany({ where: { id: ownerId } });
  } finally {
    await db.$disconnect();
  }
});

async function client() {
  const session = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, ownerId, null, issued),
  );
  if (session.status !== "issued")
    throw new Error("Expected a synthetic session");
  // The test representation contains just the owner's title. The query reads
  // the title and its revision together, scoped to the authenticated owner.
  const snapshot = () =>
    db.$transaction(async (tx) => {
      const actor = await authenticateAccessToken(
        tx,
        session.accessToken,
        clock,
      );
      if (!actor) return null;
      const row = await tx.timedAppointment.findFirst({
        where: { id: appointmentId, ownerId: actor.userId, deletedAt: null },
        select: { title: true, version: true, calendarId: true },
      });
      if (!row) return null;
      return {
        scope: {
          actorId: actor.userId,
          sessionId: actor.sessionId,
          ownerId: actor.userId,
          calendarId: row.calendarId,
          permissionsRevision: 1n,
          link: null,
          representation: "fixture-title",
          representationVersion: "1",
          queryKey: appointmentId,
          dataRevision: BigInt(row.version),
        },
        value: row.title,
      };
    });
  return {
    snapshot,
    authorize: async () => (await snapshot())?.scope ?? null,
    revoke: () =>
      db.$transaction((tx) =>
        revokeOwnedSession(tx, ownerId, session.sessionId, clock()),
      ),
  };
}
it("does not share the owner's lookup between sessions or return a hit after remote revocation", async () => {
  const first = await client(),
    second = await client();
  const seen = new Set<string>();
  const read = createAgendaReader(async (key) => {
    seen.add(key);
    if (seen.size === 1) await first.revoke();
    return "private";
  }, limits);
  expect(await read(first.authorize, first.snapshot)).toEqual({
    status: "denied",
  });
  expect(await read(second.authorize, second.snapshot)).toEqual({
    status: "hit",
    value: "private",
  });
  expect(seen.size).toBe(2);
  expect(await read(first.authorize, first.snapshot)).toEqual({
    status: "denied",
  });
});
it("drops obsolete revisions and rechecks PostgreSQL after cache failure", async () => {
  const viewer = await client();
  const current = await viewer.snapshot();
  if (!current) throw new Error("Missing fixture");
  const read = createAgendaReader(async () => {
    await db.timedAppointment.update({
      where: { id: appointmentId },
      data: { title: "Updated", version: { increment: 1 } },
    });
    return current.value;
  }, limits);
  expect(await read(viewer.authorize, viewer.snapshot)).toEqual({
    status: "miss",
  });
  const unavailable = createAgendaReader(async () => {
    throw new Error("Cache offline");
  }, limits);
  expect(await unavailable(viewer.authorize, viewer.snapshot)).toEqual({
    status: "fresh",
    value: "Updated",
  });
  expect(
    await unavailable(viewer.authorize, async () => {
      const late = await viewer.snapshot();
      await viewer.revoke();
      return late;
    }),
  ).toEqual({ status: "denied" });
});
