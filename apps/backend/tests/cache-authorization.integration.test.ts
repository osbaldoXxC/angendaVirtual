import { randomUUID } from "node:crypto";
import { once } from "node:events";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createAgendaReader } from "../src/cache/redis-adapter.js";
import { createOwnedAgendaRouter } from "../src/owned-agenda-http.js";
import { createTimedAppointmentRouter } from "../src/timed-appointment-http.js";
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
it("revalidates HTTP detail after a revision and before returning 304", async () => {
  const session = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, ownerId, null, issued),
  );
  if (session.status !== "issued") throw new Error("Expected session");
  const origin = "https://agenda.example.invalid";
  const app = express();
  app.use(
    createTimedAppointmentRouter({
      prisma: db,
      clock,
      channel: { kind: "web", origin },
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Expected loopback");
    const request = (etag?: string) =>
      fetch("http://127.0.0.1:" + address.port + "/" + appointmentId, {
        headers: {
          Origin: origin,
          Cookie: "__Host-agenda_access=" + session.accessToken,
          ...(etag ? { "If-None-Match": etag } : {}),
        },
      });
    const initial = await request();
    expect(initial.status).toBe(200);
    const etag = initial.headers.get("etag");
    if (!etag) throw new Error("Expected ETag");
    await db.timedAppointment.update({
      where: { id: appointmentId },
      data: { title: "Updated over HTTP", version: { increment: 1 } },
    });
    const changed = await request(etag);
    expect(changed.status).toBe(200);
    expect((await changed.json()).title).toBe("Updated over HTTP");
    const fresh = changed.headers.get("etag");
    if (!fresh) throw new Error("Expected updated ETag");
    expect((await request(fresh)).status).toBe(304);
    await db.$transaction((tx) =>
      revokeOwnedSession(tx, ownerId, session.sessionId, clock()),
    );
    const revoked = await request(fresh);
    expect(revoked.status).toBe(401);
    expect(await revoked.text()).toBe("");
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

it("scopes owned calendar validators to a live session", async () => {
  const first = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, ownerId, null, issued),
  );
  const second = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, ownerId, null, issued),
  );
  if (first.status !== "issued" || second.status !== "issued") {
    throw new Error("Expected two sessions");
  }
  const origin = "https://agenda.example.invalid";
  const app = express();
  app.use(
    createOwnedAgendaRouter({
      prisma: db,
      clock,
      channel: { kind: "web", origin },
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Expected loopback");
    const request = (accessToken: string, etag?: string) =>
      fetch("http://127.0.0.1:" + address.port + "/mine", {
        headers: {
          Origin: origin,
          Cookie: "__Host-agenda_access=" + accessToken,
          ...(etag ? { "If-None-Match": etag } : {}),
        },
      });
    const initial = await request(first.accessToken);
    expect(initial.status).toBe(200);
    expect(await initial.json()).toEqual({ calendarId, ownerId });
    expect(initial.headers.get("cache-control")).toContain("no-store");
    expect(initial.headers.get("access-control-expose-headers")).toBe("ETag");
    const etag = initial.headers.get("etag");
    if (!etag) throw new Error("Expected ETag");

    const unchanged = await request(first.accessToken, etag);
    expect(unchanged.status).toBe(304);
    expect(await unchanged.text()).toBe("");
    const otherSession = await request(second.accessToken, etag);
    expect(otherSession.status).toBe(200);
    expect(otherSession.headers.get("etag")).not.toBe(etag);

    await db.$transaction((tx) =>
      revokeOwnedSession(tx, ownerId, first.sessionId, clock()),
    );
    const revoked = await request(first.accessToken, etag);
    expect(revoked.status).toBe(401);
    expect(revoked.headers.has("etag")).toBe(false);
    expect(await revoked.text()).toBe("");
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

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
