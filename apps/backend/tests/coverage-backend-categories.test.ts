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

import traces from "../../../docs/operacion/evidencias/I02/T-030d/categories.json";
import { createCategoriesRouter } from "../src/categories-http.js";
app.use(createCategoriesRouter({ prisma, clock, channel }));
const category = { name: "Trabajo", color: "azul", requestKey: sid };
for (const [name, trace] of Object.entries(traces))
  it(name, async () => {
    let categoryId = "",
      digest = "";
    for (const [, s] of trace) {
      const create = !categoryId || ["repeat", "mismatch"].includes(s);
      const retire = ["removed", "retryRemoval", "busySeries"].includes(s);
      const tag = [
        "tagged",
        "retryTag",
        "assigned",
        "reminder",
        "pending",
        "past",
        "unchanged",
        "absentCategory",
      ].includes(s);
      const retry = s.startsWith("retry") || s === "repeat" || s === "mismatch";
      const target = {
        ...category,
        version: s === "stale" ? 2 : 1,
        retired_at: s === "retired" ? clock() : null,
        starts_at: new Date(now + (s === "past" ? 0 : 60000)),
        deleted_at: null,
        cancelled_at: null,
        completed_at: null,
      };
      const sets: unknown[][] = [];
      if (s !== "invalid" && s !== "expired") {
        sets.push(s === "noCalendar" ? [] : [{ id: owner }]);
        if (!create) sets.push(s === "missing" ? [] : [target]);
        if (!["noCalendar", "denied", "missing"].includes(s)) {
          sets.push(
            retry
              ? [
                  {
                    category_id: categoryId,
                    operation: "CATEGORIES",
                    result_version: create ? 1 : 2,
                    payload_digest: digest,
                  },
                ]
              : [],
          );
          if (!retry) {
            if (create) {
              if (s !== "revoked")
                sets.push(s === "duplicate" ? [{ id: actor }] : []);
            } else if (tag)
              sets.push(
                s === "absentCategory" ? [] : [{ id: categoryId }],
                [
                  {
                    category_id: s === "unchanged" ? categoryId : owner,
                    retired_at: null,
                  },
                ],
                s === "assigned" ? [{ id: owner }] : [],
                s === "reminder" ? [{ id: owner }] : [],
                s === "pending" ? [{ expires_at: new Date(now + 1) }] : [],
              );
            else {
              sets.push([{ present: s === "linked" }]);
              if (!["linked", "retired", "same", "stale"].includes(s))
                sets.push(
                  s === "busySeries"
                    ? Array(501).fill({})
                    : s === "duplicateEdit"
                      ? [{ id: actor }]
                      : [],
                );
            }
          }
        }
      }
      const { db, done, write } = synthetic(s, ...sets);
      database = db;
      const body = create
        ? {
            ...category,
            name:
              s === "invalid"
                ? " "
                : s === "mismatch"
                  ? "Cambio"
                  : category.name,
          }
        : tag
          ? { requestKey: owner, baseVersion: 1, categoryIds: [categoryId] }
          : {
              requestKey: owner,
              baseVersion: 1,
              confirmed: true,
              ...(retire
                ? {}
                : {
                    name: s === "same" ? "Trabajo" : "Reuniones",
                    color: "azul",
                  }),
            };
      const res = await post(
        create
          ? "/"
          : tag
            ? "/appointments/" + sid
            : "/" + categoryId + (retire ? "/retire" : "/edit"),
        body,
      );
      done();
      const expected =
        s === "invalid"
          ? 400
          : s === "expired" || s === "revoked"
            ? 401
            : ["missing", "noCalendar", "absentCategory"].includes(s)
              ? 404
              : s === "stale"
                ? 412
                : s === "created"
                  ? 201
                  : ["repeat", "edited", "removed", "tagged"].includes(s) ||
                      s.startsWith("retry")
                    ? 200
                    : [
                          "duplicate",
                          "duplicateEdit",
                          "mismatch",
                          "same",
                          "retired",
                          "unchanged",
                        ].includes(s)
                      ? 409
                      : 503;
      expect(res.status).toBe(expected);
      if (expected === 409)
        expect(await res.json()).toEqual({
          code: s.startsWith("duplicate")
            ? "NAME_CONFLICT"
            : s === "mismatch"
              ? "IDEMPOTENCY_CONFLICT"
              : "STATE_CONFLICT",
        });
      if (expected < 300) {
        const data = await res.json();
        if (s === "created") {
          categoryId = data.id;
          expect(categoryId).toMatch(/^[0-9a-f-]{36}$/);
        }
        expect(data).toEqual(
          create ? { id: categoryId, version: 1 } : { version: 2 },
        );
        if (!retry) {
          const receipt = write.mock.calls.find(([sql]) =>
            sql.join(" ").includes("_receipts"),
          );
          digest = String(receipt![4]);
          expect(digest).toHaveLength(64);
          expect(write.mock.calls.at(-1)![0].join(" ")).toContain("_revisions");
        }
      }
      if (expected >= 400 || retry) expect(write).not.toHaveBeenCalled();
    }
  });
