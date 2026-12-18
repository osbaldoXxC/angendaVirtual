import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { request } from "node:http";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import express from "express";
import { expect, it } from "vitest";
import {
  issueAuthenticatedSession,
  revokeOwnedSession,
} from "../src/session-tokens.js";
import { createSyncRouter } from "../src/sync-http.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

const url = process.env.DATABASE_URL;
const prepared = process.env.AGENDA_TEST_PREPARED === "1";

async function withSync(
  prisma: PrismaClient,
  clock: () => Date,
  test: (
    send: (token: string, operations: object[]) => Promise<Response>,
  ) => Promise<void>,
) {
  const app = express();
  app.use(
    "/api/v1/sync",
    createSyncRouter({ prisma, clock, channel: { kind: "mobile" } }),
  );
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing synthetic sync listener");
    // Native requests omit browser fetch-metadata headers.
    await test(
      (token, operations) =>
        new Promise<Response>((resolve, reject) => {
          const body = JSON.stringify({ operations });
          const call = request(
            {
              hostname: "127.0.0.1",
              port: address.port,
              path: "/api/v1/sync/operations",
              method: "POST",
              headers: {
                Authorization: "Bearer " + token,
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(body),
              },
            },
            (reply) => {
              let content = "";
              reply.setEncoding("utf8");
              reply.on("data", (part: string) => {
                content += part;
              });
              reply.once("error", reject);
              reply.once("end", () =>
                resolve(new Response(content, { status: reply.statusCode })),
              );
            },
          );
          call.once("error", reject);
          call.end(body);
        }),
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

it.skipIf(!prepared)(
  "uses real PostgreSQL authority for batch replay, conflict, and revocation",
  async () => {
    if (
      !url ||
      process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
      new URL(url).hostname !== "127.0.0.1" ||
      new URL(url).pathname !== "/agenda_test" ||
      new URL(url).search
    ) {
      throw new Error("Requires the isolated synthetic agenda_test database");
    }
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    });
    const userId = randomUUID();
    const visitorId = randomUUID();
    const calendarId = randomUUID();
    const userIds = { in: [userId, visitorId] };
    const now = new Date("2026-12-18T18:30:00Z");
    const clock = () => now;
    async function issue(id: string) {
      const issued = await db.$transaction((tx) =>
        issueAuthenticatedSession(tx, id, null, now),
      );
      if (issued.status !== "issued") throw new Error("Expected test session");
      return issued;
    }
    const first = {
      opId: randomUUID(),
      action: "createTimed",
      payload: {
        calendarId,
        title: "Cita ficticia",
        reason: "Lote local",
        place: "Laboratorio",
        modality: "VIRTUAL",
        visibility: "PRIVATE",
        timeZone: "UTC",
        startsAt: "2026-12-19T18:00:00Z",
      },
    };
    try {
      await db.user.create({
        data: { id: userId, calendar: { create: { id: calendarId } } },
      });
      await db.user.create({ data: { id: visitorId } });
      const owner = await issue(userId);
      const visitor = await issue(visitorId);
      await withSync(db, clock, async (send) => {
        const denied = await send(owner.accessToken, [first]);
        expect(denied.status).toBe(503);
        expect(
          await db.timedAppointment.count({ where: { ownerId: userId } }),
        ).toBe(0);
      });
      await withSyntheticCustody(async (guarded) => {
        await withSync(guarded, clock, async (send) => {
          const forbidden = await send(visitor.accessToken, [first]);
          expect(forbidden.status).toBe(200);
          expect(await forbidden.json()).toEqual({
            results: [
              { opId: first.opId, status: "rejected", code: "NOT_AVAILABLE" },
            ],
          });

          const applied = await send(owner.accessToken, [first]);
          expect(applied.status).toBe(200);
          const stored = await db.timedAppointment.findFirstOrThrow({
            where: { ownerId: userId },
            select: { id: true, title: true, version: true },
          });
          expect(await applied.json()).toEqual({
            results: [
              { opId: first.opId, status: "applied", resultId: stored.id },
            ],
          });
          const replayed = await send(owner.accessToken, [first]);
          expect(await replayed.json()).toEqual({
            results: [
              { opId: first.opId, status: "replayed", resultId: stored.id },
            ],
          });

          const conflicting = {
            ...first,
            payload: { ...first.payload, title: "Otra intención" },
          };
          const dependent = {
            ...first,
            opId: randomUUID(),
            dependsOn: [first.opId],
          };
          const conflict = await send(owner.accessToken, [
            conflicting,
            dependent,
          ]);
          expect(conflict.status).toBe(200);
          expect(await conflict.json()).toEqual({
            results: [
              {
                opId: first.opId,
                status: "conflict",
                code: "IDEMPOTENCY_CONFLICT",
              },
              {
                opId: dependent.opId,
                status: "blocked",
                code: "DEPENDENCY_NOT_APPLIED",
              },
            ],
          });

          await db.$transaction((tx) =>
            revokeOwnedSession(tx, userId, owner.sessionId, now),
          );
          const revoked = await send(owner.accessToken, [first]);
          expect(revoked.status).toBe(401);
          expect(await revoked.text()).toBe("");
          expect(
            await db.timedAppointment.findMany({
              where: { ownerId: userId },
              select: { id: true, title: true, version: true },
            }),
          ).toEqual([
            { id: stored.id, title: first.payload.title, version: 1 },
          ]);
        });
      });
    } finally {
      try {
        await db.$transaction([
          db.timedAppointmentAudit.deleteMany({ where: { ownerId: userId } }),
          db.timedAppointmentRevision.deleteMany({
            where: { ownerId: userId },
          }),
          db.timedAppointmentRequest.deleteMany({ where: { ownerId: userId } }),
          db.timedAppointmentCategorySet.deleteMany({
            where: { ownerId: userId },
          }),
          db.timedAppointment.deleteMany({ where: { ownerId: userId } }),
          db.refreshToken.deleteMany({
            where: { session: { userId: userIds } },
          }),
          db.authSession.deleteMany({ where: { userId: userIds } }),
          db.calendar.deleteMany({ where: { ownerId: userId } }),
          db.user.deleteMany({ where: { id: userIds } }),
        ]);
      } finally {
        await db.$disconnect();
      }
    }
  },
  30000,
);
