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
  const tx = { $queryRaw: query, $executeRaw: write };
  const db = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => work(tx),
  } as unknown as PrismaClient;
  return {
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

import traces from "../../../docs/operacion/evidencias/I02/T-030d/schedule.json";
import { createReminderRouter } from "../src/reminder-http.js";
app.use(createReminderRouter({ prisma, clock, channel }));
for (const delegated of [false, true])
  for (const [name, trace] of Object.entries(traces)) {
    if (
      !delegated &&
      [
        "Inactive",
        "Private",
        "NoAssignment",
        "DifferentRevision",
        "Pending",
      ].includes(name)
    )
      continue;
    it(name + (delegated ? " assisted" : " own"), async () => {
      const recipientId = delegated ? owner : actor,
        due = new Date(now + 60000);
      let reminderId = "";
      for (const [, s] of trace) {
        const sets: unknown[][] = [];
        const cancel = !!reminderId && s !== "repeat";
        if (cancel) {
          sets.push(
            [{ id: owner }],
            s === "missingReminder"
              ? []
              : [
                  {
                    id: reminderId,
                    processed_at: s === "processing" ? clock() : null,
                    cancelled_at: null,
                  },
                ],
          );
          if (s !== "missingReminder")
            sets.push([
              {
                dispatched_at: s === "dispatched" ? clock() : null,
                delivery_attempted_at: s === "attempted" ? clock() : null,
              },
            ]);
        } else if (s !== "invalid" && s !== "expired") {
          sets.push(s === "missing" ? [] : [{ id: owner }]);
          if (delegated && s !== "missing")
            sets.push(
              s === "inactive" ? [] : [{ status: "ACTIVE", revision: 3 }],
            );
          if (s !== "missing" && s !== "inactive") {
            sets.push([
              {
                version: s === "stale" ? 2 : 1,
                visibility: s === "private" ? "PRIVATE" : "SHARED",
                starts_at: new Date(now + (s === "past" ? 0 : 120000)),
                deleted_at: s === "deleted" ? clock() : null,
                cancelled_at: s === "cancelled" ? clock() : null,
                completed_at: s === "completed" ? clock() : null,
              },
            ]);
            if (!delegated) sets.push([]);
            if (delegated) {
              sets.push(
                s === "noAssignment"
                  ? []
                  : [
                      {
                        id: sid,
                        link_revision: s === "differentRevision" ? 1 : 3,
                        completed_at: null,
                      },
                    ],
              );
              if (!["noAssignment", "differentRevision", "private"].includes(s))
                sets.push(s === "pending" ? [{ assignment_id: sid }] : []);
            }
            if (
              ![
                "noAssignment",
                "differentRevision",
                "private",
                "pending",
                "denied",
              ].includes(s)
            ) {
              sets.push(s === "batch" ? [{ request_key: owner }] : []);
              if (s !== "batch") sets.push([{ id: recipientId }]);
              if (
                [
                  "limit",
                  "late",
                  "incompatible",
                  "scheduled",
                  "repeat",
                ].includes(s)
              ) {
                sets.push([{ offset_ms: 60000n }]);
                if (s !== "limit" && s !== "late")
                  sets.push(
                    s === "scheduled"
                      ? []
                      : [
                          {
                            due_at: s === "repeat" ? due : clock(),
                            processed_at: null,
                            cancelled_at: null,
                          },
                        ],
                  );
              }
            }
          }
        }
        const { db, done, write } = synthetic(s, ...sets);
        database = db;
        const res = await post(
          cancel ? "/cancel" : "/create",
          cancel
            ? { reminderId }
            : {
                recipientId,
                appointmentId: sid,
                revision: 1,
                confirmed: s !== "invalid",
                customOffsetMs:
                  s === "limit"
                    ? Array.from({ length: 21 }, (_, i) => 60000 + i)
                    : s === "late"
                      ? [120000]
                      : [60000, 60000],
              },
        );
        done();
        const expected =
          s === "invalid"
            ? 400
            : ["revoked", "expired"].includes(s)
              ? 401
              : [
                    "missing",
                    "inactive",
                    "noAssignment",
                    "private",
                    "differentRevision",
                    "missingReminder",
                  ].includes(s)
                ? 404
                : s === "stale"
                  ? 412
                  : s === "limit" || s === "batch"
                    ? 409
                    : s === "removed"
                      ? 204
                      : s === "repeat" || s === "scheduled"
                        ? 200
                        : 503;
        expect(res.status).toBe(expected);
        if (expected === 409)
          expect(await res.json()).toEqual({
            code: s === "limit" ? "REMINDER_LIMIT" : "ALREADY_CONFIGURED",
          });
        if (expected === 200) {
          expect(await res.json()).toEqual({ status: "scheduled" });
          expect(write).toHaveBeenCalledTimes(s === "scheduled" ? 3 : 1);
          if (s === "scheduled") {
            reminderId = String(write.mock.calls[1][1]);
            expect(write.mock.calls[1].slice(2, 7)).toEqual([
              actor,
              sid,
              1,
              recipientId,
              due,
            ]);
            expect(write.mock.calls[2][2]).toBe(reminderId);
          }
        } else if (s === "removed") {
          expect(write).toHaveBeenCalledTimes(2);
          for (const call of write.mock.calls)
            expect(call).toContain(reminderId);
        } else expect(write).not.toHaveBeenCalled();
      }
    });
  }
