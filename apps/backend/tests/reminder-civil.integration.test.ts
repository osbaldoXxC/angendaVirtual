import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import express from "express";
import { beforeAll, afterAll, expect, it } from "vitest";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { createReminderRouter } from "../src/reminder-http.js";
import {
  changeCivilReminders,
  expireCivilReminders,
} from "../src/reminder-civil.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

const url = process.env.DATABASE_URL;
if (
  !url ||
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/agenda_test" ||
  !["postgresql:", "postgres:"].includes(new URL(url).protocol) ||
  !["", "?schema=public"].includes(new URL(url).search)
)
  throw new Error("Requires isolated synthetic agenda_test");
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const ownerId = randomUUID(),
  otherId = randomUUID(),
  calendarId = randomUUID(),
  appointmentId = randomUUID();
const createdAt = new Date("2026-11-01T05:29:00Z");
const origin = "https://agenda.example.invalid";
const input = {
  appointmentId,
  revision: 1,
  confirmed: true,
  timeZone: "America/New_York",
  anchors: ["2026-11-01T01:30:00-04:00", "2026-11-01T01:30:00-05:00"],
};
let owner: string, other: string;
async function token(userId: string) {
  const result = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, userId, null, createdAt),
  );
  if (result.status !== "issued") throw new Error("Session unavailable");
  return result.accessToken;
}
beforeAll(async () => {
  await db.user.create({
    data: { id: ownerId, calendar: { create: { id: calendarId } } },
  });
  await db.user.create({ data: { id: otherId } });
  owner = await token(ownerId);
  other = await token(otherId);
  await db.civilAppointment.create({
    data: {
      id: appointmentId,
      ownerId,
      calendarId,
      temporalType: "DATE_ONLY",
      startDate: new Date("2026-11-01T00:00:00Z"),
      title: "Prueba",
      reason: "Test",
      place: "Local",
      modality: "VIRTUAL",
      priority: "NORMAL",
      visibility: "PRIVATE",
      createdAt,
    },
  });
});
afterAll(async () => {
  const users = { in: [ownerId, otherId] };
  await db.civilReminder.deleteMany({ where: { appointmentId } });
  await db.civilAppointment.deleteMany({ where: { id: appointmentId } });
  await db.refreshToken.deleteMany({ where: { session: { userId: users } } });
  await db.authSession.deleteMany({ where: { userId: users } });
  await db.calendar.deleteMany({ where: { ownerId } });
  await db.user.deleteMany({ where: { id: users } });
  await db.$disconnect();
});

it("does not persist choices or expire work without write authority", async () => {
  expect(
    await changeCivilReminders(db, owner, "create", input, () => createdAt),
  ).toEqual({ status: "unavailable" });
  expect(await expireCivilReminders(db, () => createdAt)).toEqual({
    status: "unavailable",
  });
  expect(await db.civilReminder.count({ where: { appointmentId } })).toBe(0);
});

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "stores and recovers only confirmed owner reminders over HTTP",
  async () => {
    await withSyntheticCustody(async (guarded) => {
      let now = new Date(createdAt.getTime() + 1000);
      const clock = () => now;
      const app = express();
      app.use(
        "/api/v1/reminders",
        createReminderRouter({
          prisma: guarded,
          clock,
          channel: { kind: "web", origin },
        }),
      );
      const server = app.listen(0, "127.0.0.1");
      try {
        await once(server, "listening");
        const address = server.address();
        if (!address || typeof address === "string")
          throw new Error("Missing test port");
        const base =
          "http://127.0.0.1:" + address.port + "/api/v1/reminders/civil/";
        const send = (
          action: string,
          body: unknown,
          user = owner,
          csrf = "1",
        ) =>
          fetch(base + action, {
            method: "POST",
            headers: {
              Origin: origin,
              Cookie: "__Host-agenda_access=" + user,
              "X-Agenda-CSRF": csrf,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
          });
        const read = (user = owner) =>
          fetch(base + "appointment/" + appointmentId, {
            headers: { Origin: origin, Cookie: "__Host-agenda_access=" + user },
          });
        const list = async () => {
          const r = await read();
          expect(r.status).toBe(200);
          return (
            (await r.json()) as {
              items: { id: string; dueAt: string; timeZone: string }[];
            }
          ).items;
        };
        for (const [route, method] of [
          ["create", "POST"],
          ["cancel", "POST"],
          ["appointment/" + appointmentId, "GET"],
        ]) {
          const preflight = await fetch(base + route, {
            method: "OPTIONS",
            headers: {
              Origin: origin,
              "Access-Control-Request-Method": method,
              "Access-Control-Request-Headers": "content-type, x-agenda-csrf",
            },
          });
          expect(preflight.status).toBe(204);
          expect(preflight.headers.get("Access-Control-Allow-Methods")).toBe(
            method,
          );
        }
        expect((await send("create", input, owner, "")).status).toBe(403);
        expect((await send("create", input, "bad")).status).toBe(401);
        expect((await send("create", input, other)).status).toBe(404);
        expect(
          (await send("create", { ...input, confirmed: false })).status,
        ).toBe(400);
        expect((await send("create", { ...input, revision: 2 })).status).toBe(
          412,
        );
        for (const invalid of [
          "2026-11-01T01:30:00",
          "2026-11-02T01:30:00-05:00",
          "2026-11-01T01:30:00-03:00",
        ]) {
          expect(
            (
              await send("create", {
                ...input,
                anchors: [input.anchors[0], invalid],
              })
            ).status,
          ).toBe(400);
        }
        const tooMany = Array.from(
          { length: 21 },
          (_, i) => "2026-11-01T10:" + String(i).padStart(2, "0") + ":00-05:00",
        );
        expect(
          (await send("create", { ...input, anchors: tooMany })).status,
        ).toBe(409);
        expect(await list()).toEqual([]);
        expect(
          (
            await send("create", {
              ...input,
              anchors: [...input.anchors, input.anchors[0]],
            })
          ).status,
        ).toBe(200);
        expect((await send("create", input)).status).toBe(200);
        expect((await read(other)).status).toBe(404);
        const rows = await list();
        expect(rows.map((row) => row.dueAt)).toEqual(
          input.anchors.map((a) => new Date(a).toISOString()),
        );
        expect(rows.every((row) => row.timeZone === input.timeZone)).toBe(true);
        const cancel = { appointmentId, revision: 1, reminderId: rows[1].id };
        expect((await send("cancel", cancel, other)).status).toBe(404);
        expect((await send("cancel", cancel)).status).toBe(204);
        expect((await send("cancel", cancel)).status).toBe(204);
        expect((await send("create", input)).status).toBe(409);
        expect(await list()).toEqual([rows[0]]);
        now = new Date(input.anchors[0]);
        expect(await list()).toEqual([]);
        expect((await send("create", input)).status).toBe(409);
        expect(await expireCivilReminders(guarded, clock)).toEqual({
          status: "ok",
          count: 1,
        });
        expect(await expireCivilReminders(guarded, clock)).toEqual({
          status: "ok",
          count: 0,
        });
        expect(
          await db.civilReminder.findUniqueOrThrow({
            where: { id: rows[0].id },
          }),
        ).toMatchObject({ expiredAt: now, cancelledAt: null });
        expect(await db.civilReminder.count({ where: { appointmentId } })).toBe(
          2,
        );
        // A new all-day revision uses its first civil date only.
        await db.civilAppointment.update({
          where: { id: appointmentId },
          data: {
            temporalType: "ALL_DAY",
            endDate: new Date("2026-11-03T00:00:00Z"),
            busy: true,
            version: 2,
          },
        });
        expect((await send("create", input)).status).toBe(412);
        const allDay = { ...input, revision: 2, anchors: tooMany.slice(0, 20) };
        expect(
          (
            await send("create", {
              ...allDay,
              anchors: ["2026-11-02T10:00:00-05:00"],
            })
          ).status,
        ).toBe(400);
        expect((await send("create", allDay)).status).toBe(200);
        expect(
          (await send("create", { ...allDay, anchors: [tooMany[20]] })).status,
        ).toBe(409);
        expect(
          (
            await send("create", {
              ...allDay,
              timeZone: "UTC",
              anchors: ["2026-11-01T11:00:00Z"],
            })
          ).status,
        ).toBe(409);
        expect(await list()).toHaveLength(20);
        await db.civilAppointment.update({
          where: { id: appointmentId },
          data: { version: 3 },
        });
        expect(await list()).toEqual([]);
        await db.civilAppointment.update({
          where: { id: appointmentId },
          data: { cancelledAt: now },
        });
        expect((await send("create", { ...allDay, revision: 3 })).status).toBe(
          409,
        );
        expect((await read()).status).toBe(404);
        expect(
          await db.reminderDeliveryAttempt.count({
            where: { civilReminder: { appointmentId } },
          }),
        ).toBe(0);
      } finally {
        server.close();
        server.closeAllConnections();
      }
    });
  },
);
