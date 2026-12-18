import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { once } from "node:events";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createAgendaCacheKey } from "../src/cache/agenda-keys.js";
import { createAgendaReader } from "../src/cache/redis-adapter.js";
import { createSharedAgendaRouter } from "../src/shared-agenda-http.js";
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

it("checks the live assistant link before shared detail and ignores an old validator", async () => {
  const assistantId = randomUUID();
  const linkId = randomUUID();
  const sharedId = randomUUID();
  await db.user.create({ data: { id: assistantId } });
  try {
    await db.ownerAssistantLink.create({
      data: { id: linkId, ownerId, assistantId, status: "ACTIVE", revision: 1 },
    });
    await db.timedAppointment.create({
      data: {
        id: sharedId,
        ownerId,
        calendarId,
        createdAt: issued,
        startsAt: new Date("2026-12-18T15:00:00Z"),
        timeZone: "UTC",
        title: "Shared fixture",
        reason: "Test",
        place: "Local",
        modality: "VIRTUAL",
        priority: "NORMAL",
        visibility: "SHARED",
      },
    });
    const session = await db.$transaction((tx) =>
      issueAuthenticatedSession(tx, assistantId, null, issued),
    );
    if (session.status !== "issued")
      throw new Error("Expected assistant session");

    const origin = "https://agenda.example.invalid";
    const app = express();
    app.use(
      createSharedAgendaRouter({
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
      const request = () =>
        fetch(
          "http://127.0.0.1:" +
            address.port +
            "/" +
            ownerId +
            "/appointments/" +
            sharedId,
          {
            headers: {
              Origin: origin,
              Cookie: "__Host-agenda_access=" + session.accessToken,
              "If-None-Match": '"' + "a".repeat(64) + '"',
            },
          },
        );
      const active = await request();
      expect(active.status).toBe(200);
      expect(active.headers.has("etag")).toBe(false);
      expect((await active.json()).id).toBe(sharedId);
      await db.ownerAssistantLink.update({
        where: { id: linkId },
        data: { status: "REVOKED", revision: { increment: 1 } },
      });

      const revoked = await request();
      expect(revoked.status).toBe(404);
      expect(revoked.headers.has("etag")).toBe(false);
      expect(await revoked.text()).toBe("");
      const actor = await db.$transaction((tx) =>
        authenticateAccessToken(tx, session.accessToken, clock),
      );
      expect(actor?.userId).toBe(assistantId);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  } finally {
    await db.refreshToken.deleteMany({
      where: { session: { userId: assistantId } },
    });
    await db.authSession.deleteMany({ where: { userId: assistantId } });
    await db.ownerAssistantLink.deleteMany({ where: { id: linkId } });
    await db.timedAppointment.deleteMany({ where: { id: sharedId } });
    await db.user.deleteMany({ where: { id: assistantId } });
  }
});

const redisPort = process.env.AGENDA_SYNTHETIC_REDIS_PORT ?? "";

it.skipIf(!redisPort)(
  "uses Redis only under the current PostgreSQL scope and falls back on a Redis error",
  async () => {
    if (
      !redisPort ||
      !/^[0-9]{4,5}$/.test(redisPort) ||
      Number(redisPort) > 65535
    )
      throw new Error("Expected the port of an isolated loopback Redis");
    const redisCli = process.env.AGENDA_SYNTHETIC_REDIS_CLI || "redis-cli";
    const run = promisify(execFile);
    async function redis(args: string[], signal?: AbortSignal) {
      const base = ["--raw", "-e", "-h", "127.0.0.1", "-p", redisPort];
      const useWsl = process.env.AGENDA_SYNTHETIC_REDIS_WSL === "1";
      const result = await run(
        useWsl ? "wsl.exe" : redisCli,
        useWsl
          ? ["-d", "Ubuntu", "--", redisCli, ...base, ...args]
          : [...base, ...args],
        { encoding: "utf8", signal, timeout: 3500, maxBuffer: 1024 },
      );
      return result.stdout.trimEnd();
    }

    const actor = await client();
    const original = await actor.snapshot();
    if (!original) throw new Error("Expected an authorized fixture");
    const key = createAgendaCacheKey(original.scope);
    await redis(["SET", key, original.value, "EX", "60"]);
    try {
      const lookedUp: string[] = [];
      const read = createAgendaReader(async (requestKey, signal) => {
        lookedUp.push(requestKey);
        const value = await redis(["GET", requestKey], signal);
        return value || null;
      }, limits);

      expect(await read(actor.authorize, actor.snapshot)).toEqual({
        status: "hit",
        value: original.value,
      });

      await db.timedAppointment.update({
        where: { id: appointmentId },
        data: { title: "New SQL revision", version: { increment: 1 } },
      });
      const current = await actor.snapshot();
      if (!current) throw new Error("Expected the revised fixture");
      const newKey = createAgendaCacheKey(current.scope);
      expect(newKey).not.toBe(key);
      expect(await redis(["GET", key])).toBe(original.value);
      expect(await read(actor.authorize, actor.snapshot)).toEqual({
        status: "fresh",
        value: current.value,
      });

      await redis(["LPUSH", newKey, "wrong-type"]);
      await redis(["EXPIRE", newKey, "60"]);
      try {
        await expect(redis(["GET", newKey])).rejects.toThrow();
        expect(await read(actor.authorize, actor.snapshot)).toEqual({
          status: "fresh",
          value: current.value,
        });
        await actor.revoke();
        expect(await read(actor.authorize, actor.snapshot)).toEqual({
          status: "denied",
        });
        expect(lookedUp).toEqual([key, newKey, newKey]);
      } finally {
        await redis(["DEL", newKey]);
      }
    } finally {
      await redis(["DEL", key]);
    }
  },
  45_000,
);
