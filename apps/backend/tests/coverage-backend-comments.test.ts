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
        return checks > 2 && mode === "revoked"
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
      if (mode === "revoked") expect(checks).toBe(3);
    },
  };
}
let database: PrismaClient;
const prisma = {
  $transaction: (work: Parameters<PrismaClient["$transaction"]>[0]) =>
    database.$transaction(work),
} as PrismaClient;

import traces from "../../../docs/operacion/evidencias/I02/T-030d/comments.json";
import { createAppointmentCommentsRouter } from "../src/appointment-comments-http.js";
app.use(createAppointmentCommentsRouter({ prisma, clock, channel }));
for (const delegated of [false, true])
  for (const [name, trace] of Object.entries(traces)) {
    if (!delegated && ["Private", "NoLink"].includes(name)) continue;
    it(name + (delegated ? " delegated" : " own"), async () => {
      let key = "",
        digest = "";
      const path = "/" + sid + "/comments";
      for (const [, s] of trace) {
        const retry = s === "retry" || s === "conflict",
          create = !key || retry,
          listing = ["list", "updated", "absent"].includes(s);
        const sets: unknown[][] = [];
        const content = s === "updated" ? "Corrección" : "Comentario";
        if (!["empty", "expired"].includes(s)) {
          sets.push(
            [{ owner_id: delegated ? owner : actor }],
            s === "noCalendar" ? [] : [{ id: owner }],
          );
          if (delegated && s !== "noCalendar")
            sets.push(
              s === "noLink" ? [] : [{ status: "ACTIVE", revision: 1 }],
            );
          if (!["noCalendar", "noLink"].includes(s)) {
            sets.push([
              {
                version: s === "stale" ? 2 : 1,
                visibility: delegated && s !== "private" ? "SHARED" : "PRIVATE",
                visibility_epoch: 2,
                starts_at: new Date(now + (s === "past" ? 0 : 60000)),
                deleted_at: s === "gone" ? clock() : null,
                cancelled_at: s === "cancelled" ? clock() : null,
                completed_at: null,
              },
            ]);
            if (!["denied", "private", "gone"].includes(s)) {
              if (listing)
                sets.push(
                  s === "absent"
                    ? []
                    : [
                        {
                          id: key,
                          author_id: actor,
                          body: content,
                          version: s === "updated" ? 2 : 1,
                          created_at: clock(),
                          updated_at: clock(),
                          privateNote: "hidden",
                        },
                      ],
                );
              else {
                sets.push(
                  retry
                    ? [
                        {
                          operation: "CREATE",
                          comment_id: key,
                          payload_digest: digest,
                          result_version: 1,
                        },
                      ]
                    : [],
                );
                if (!create)
                  sets.push(
                    s === "removed"
                      ? []
                      : [
                          {
                            version: s === "revision" ? 2 : 1,
                            deleted_at: s === "deleted" ? clock() : null,
                          },
                        ],
                  );
              }
            }
          }
        }
        const { db, done, write } = synthetic(s, ...sets);
        database = db;
        const res = listing
          ? await fetch(base + path, { headers })
          : await post(
              path +
                (create
                  ? ""
                  : "/" + key + (s === "erase" ? "/delete" : "/edit")),
              {
                appointmentVersion: 1,
                requestKey: create ? sid : owner,
                ...(create
                  ? {
                      text:
                        s === "empty"
                          ? " "
                          : s === "conflict"
                            ? "Otro"
                            : "Comentario",
                    }
                  : {
                      commentVersion: 1,
                      ...(s === "erase"
                        ? { confirmed: true }
                        : { text: "Corrección" }),
                    }),
              },
            );
        done();
        const expected =
          s === "empty"
            ? 400
            : s === "revoked" || s === "expired"
              ? 401
              : ["gone", "private", "noLink", "removed", "noCalendar"].includes(
                    s,
                  )
                ? 404
                : ["cancelled", "past", "denied"].includes(s)
                  ? 503
                  : ["stale", "deleted", "revision"].includes(s)
                    ? 412
                    : s === "conflict"
                      ? 409
                      : s === "created"
                        ? 201
                        : 200;
        expect(res.status).toBe(expected);
        if (listing)
          expect(await res.json()).toEqual({
            items:
              s === "absent"
                ? []
                : [
                    {
                      id: key,
                      authorId: actor,
                      text: content,
                      version: s === "updated" ? 2 : 1,
                      createdAt: clock().toISOString(),
                      updatedAt: clock().toISOString(),
                    },
                  ],
            nextCursor: null,
          });
        else if (expected < 300) {
          const data = await res.json();
          if (!key) {
            key = data.id;
            digest = String(write.mock.lastCall![5]);
            expect(key).toHaveLength(36);
          }
          expect(data).toEqual({ id: key, version: create ? 1 : 2 });
          if (!retry) {
            expect(write.mock.lastCall![4]).toBe(
              create ? "CREATE" : s === "erase" ? "DELETE" : "EDIT",
            );
            expect(write.mock.calls.at(-3)![3]).toBe(
              s === "erase" ? null : create ? "Comentario" : "Corrección",
            );
          }
        } else if (expected === 503 || expected === 409)
          expect(await res.json()).toEqual({
            code:
              expected === 503 ? "COMMENT_UNAVAILABLE" : "IDEMPOTENCY_CONFLICT",
          });
        if (listing || retry || expected >= 400)
          expect(write).not.toHaveBeenCalled();
      }
    });
  }
