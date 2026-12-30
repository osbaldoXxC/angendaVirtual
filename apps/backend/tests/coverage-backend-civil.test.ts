import { expect, it, vi, afterAll, beforeAll } from "vitest";
import { once } from "node:events";
import express from "express";
const origin = "https://agenda.example.invalid",
  token = "A".repeat(43);
const headers = {
  Origin: origin,
  Cookie: "__Host-agenda_access=" + token,
  "X-Agenda-CSRF": "1",
  "Content-Type": "application/json",
};
const channel = { kind: "web" as const, origin };
const app = express();
let server: ReturnType<typeof app.listen>, base: string;
beforeAll(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("listener");
  base = "http://127.0.0.1:" + addr.port;
});
afterAll(async () => {
  server.close();
  await once(server, "close");
});
const post = (path: string, body: unknown = {}) =>
  fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) });
import type { PrismaClient } from "@prisma/client";
import { holdRpoWriteAuthority } from "../src/rpo-write-authority.js";
vi.mock("../src/rpo-write-authority.js", () => ({
  holdRpoWriteAuthority: vi.fn(),
}));
const actor = "00000000-0000-4000-8000-000000000001",
  owner = "00000000-0000-4000-8000-000000000002",
  sid = "00000000-0000-4000-8000-000000000003";
const now = Date.parse("2026-06-01T12:00:00Z"),
  clock = () => new Date(now);
function synthetic(mode: string, ...sets: unknown[][]) {
  vi.mocked(holdRpoWriteAuthority)
    .mockReset()
    .mockResolvedValue(mode !== "denied");
  let checks = 0;
  const query = vi.fn(
    async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const sql = parts.join("?").trim();
      if (sql.startsWith("SELECT id FROM auth_sessions"))
        return mode === "expired" ? [] : [{ id: sid }];
      if (sql.startsWith("UPDATE auth_sessions")) {
        checks++;
        return checks > 1 && mode === "revoked"
          ? []
          : [{ user_id: actor, id: sid }];
      }
      if (!sets.length)
        throw Error(
          "unexpected query " +
            sql.slice(0, 60) +
            " with " +
            values.length +
            " parameters",
        );
      return sets.shift();
    },
  );
  const write = vi.fn(
    async (_parts: TemplateStringsArray, ..._values: unknown[]) => 1,
  );
  const tx = {
    civilReminder: {
      findFirst: vi.fn(),
      createMany: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    reminderDeliveryAttempt: { count: vi.fn() },
    $queryRaw: query,
    $executeRaw: write,
  };
  const db = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => work(tx),
  } as unknown as PrismaClient;
  return {
    tx,
    query,
    write,
    db,
    done: () => {
      expect(sets).toEqual([]);
      if (mode === "revoked") expect(checks).toBe(2);
    },
  };
}
let database: PrismaClient;
const prisma = {
  $transaction: (work: Parameters<PrismaClient["$transaction"]>[0]) =>
    database.$transaction(work),
} as PrismaClient;

import traces from "../../../docs/operacion/evidencias/I02/T-030d/civil.json";
import { createReminderRouter } from "../src/reminder-http.js";
import {
  lockCivilDelivery,
  expireCivilReminders,
} from "../src/reminder-civil.js";
app.use(createReminderRouter({ prisma, clock, channel }));
const anchor = "2026-06-01T15:00:00+00:00",
  dueAt = new Date(anchor);
for (const [name, trace] of Object.entries(traces))
  it(name, async () => {
    let reminderId = "";
    for (const [, s] of trace) {
      const appointment = {
        version: s === "stale" ? 2 : 1,
        startDate: "2026-06-01",
        recurring: true,
        zone: ["zone", "changedZone"].includes(s) ? "America/New_York" : "UTC",
        completedAt: s === "completed" ? clock() : null,
        cancelledAt: null,
        deletedAt: s === "deleted" ? clock() : null,
      };
      if (["due", "sessionEnds", "changedZone", "noCredential"].includes(s)) {
        const expires_at = new Date(
          dueAt.getTime() + (s === "sessionEnds" ? 0 : 60000),
        );
        const { tx, done } = synthetic(
          s,
          [{ user_id: actor, expires_at }],
          [{ id: owner }],
          [appointment],
          [{ due_at: dueAt, time_zone: "UTC" }],
          ...(s === "due"
            ? [[{ user_id: actor }]]
            : s === "noCredential"
              ? [[]]
              : []),
        );
        tx.civilReminder.findFirst.mockResolvedValue({ appointmentId: owner });
        expect(
          await lockCivilDelivery(tx as never, reminderId, sid, clock()),
        ).toEqual(
          s === "due"
            ? {
                dueAt,
                consentBy: clock(),
                attemptedAt: null,
                validUntil: expires_at.getTime(),
              }
            : null,
        );
        done();
        continue;
      }
      if (s === "list") {
        const { db, tx, done } = synthetic(s, [appointment]);
        database = db;
        const item = { id: reminderId, revision: 1, dueAt, timeZone: "UTC" };
        tx.civilReminder.findMany.mockResolvedValue([
          item,
          { ...item, dueAt: clock() },
        ]);
        const res = await fetch(base + "/civil/appointment/" + owner, {
          headers,
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
          items: [{ ...item, dueAt: dueAt.toISOString() }],
        });
        done();
        continue;
      }
      const cancel = [
        "lost",
        "attempted",
        "ranLate",
        "cancelled",
        "again",
      ].includes(s);
      const sets: unknown[][] = [];
      if (s !== "invalid" && s !== "expired") {
        sets.push([{ id: owner }], s === "noAppointment" ? [] : [appointment]);
        if (!["noAppointment", "deleted", "completed", "stale"].includes(s))
          sets.push(
            !reminderId || s === "lost"
              ? []
              : [
                  {
                    id: reminderId,
                    dueAt: s === "ranLate" ? clock() : dueAt,
                    confirmedAt: clock(),
                    timeZone: "UTC",
                    cancelledAt:
                      s === "again" || s === "blocked" ? clock() : null,
                    expiredAt: null,
                  },
                ],
          );
      }
      const { db, tx, done } = synthetic(s, ...sets);
      database = db;
      tx.reminderDeliveryAttempt.count.mockResolvedValue(
        s === "attempted" ? 1 : 0,
      );
      const anchors =
        s === "past"
          ? ["2026-06-01T12:00:00+00:00"]
          : s === "wrongDay"
            ? ["2026-06-02T15:00:00+00:00"]
            : s === "limit"
              ? Array.from(
                  { length: 21 },
                  (_, i) =>
                    "2026-06-01T15:" + String(i).padStart(2, "0") + ":00+00:00",
                )
              : [anchor, anchor];
      const res = await post(cancel ? "/civil/cancel" : "/civil/create", {
        appointmentId: owner,
        revision: 1,
        ...(cancel
          ? { reminderId }
          : { timeZone: "UTC", confirmed: s !== "invalid", anchors }),
      });
      done();
      const expected = ["invalid", "wrongDay"].includes(s)
        ? 400
        : s === "expired" || s === "revoked"
          ? 401
          : ["lost", "deleted", "noAppointment"].includes(s)
            ? 404
            : s === "stale"
              ? 412
              : s === "denied"
                ? 503
                : s === "scheduled" || s === "repeat"
                  ? 200
                  : s === "cancelled" || s === "again"
                    ? 204
                    : 409;
      expect(res.status).toBe(expected);
      if (expected === 409)
        expect(await res.json()).toEqual({
          code:
            s === "limit"
              ? "REMINDER_LIMIT"
              : s === "past" || s === "ranLate"
                ? "REMINDER_EXPIRED"
                : "STATE_CONFLICT",
        });
      if (s === "scheduled") {
        const data = tx.civilReminder.createMany.mock.calls[0][0].data;
        expect(data).toHaveLength(1);
        expect(data[0]).toMatchObject({
          ownerId: actor,
          appointmentId: owner,
          dueAt,
          revision: 1,
          timeZone: "UTC",
        });
        reminderId = data[0].id;
      } else expect(tx.civilReminder.createMany).not.toHaveBeenCalled();
      expect(tx.civilReminder.update).toHaveBeenCalledTimes(
        s === "cancelled" ? 1 : 0,
      );
      if (s === "ranLate")
        expect(await expireCivilReminders(db, clock)).toEqual({
          status: "ok",
          count: 1,
        });
    }
  });
