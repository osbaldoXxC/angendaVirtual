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

import traces from "../../../docs/operacion/evidencias/I02/T-030d/modalities.json";
import { createCustomModalitiesRouter } from "../src/custom-modalities-http.js";
app.use(createCustomModalitiesRouter({ prisma, clock, channel }));
for (const delegated of [false, true])
  for (const [name, trace] of Object.entries(traces)) {
    if (
      (!delegated && name === "NoLink") ||
      (delegated && ["History", "Archived"].includes(name))
    )
      continue;
    it(name + (delegated ? " delegated" : " own"), async () => {
      let key = "",
        digest = "";
      const prefix = "/" + (delegated ? owner : "me"),
        link = delegated ? [[{ status: "ACTIVE", revision: 1 }]] : [];
      for (const [, s] of trace) {
        if (["list", "history", "archived"].includes(s)) {
          const row = { id: key, name: "Sala", version: s === "list" ? 1 : 2 };
          const { db, done } = synthetic(
            s,
            ...(s === "list" ? link : s === "history" ? [[{ id: key }]] : []),
            [
              s === "archived"
                ? { ...row, retired_at: clock() }
                : s === "history"
                  ? {
                      version: 2,
                      actor_id: actor,
                      operation: "EDIT",
                      occurred_at: clock(),
                      name: "Reunión",
                    }
                  : row,
            ],
          );
          database = db;
          const res = await fetch(
            base +
              prefix +
              (s === "list"
                ? ""
                : s === "history"
                  ? "/" + key + "/history"
                  : "/retired"),
            { headers },
          );
          done();
          expect(res.status).toBe(200);
          expect(await res.json()).toEqual({
            items: [
              s === "history"
                ? {
                    version: 2,
                    actorId: actor,
                    operation: "EDIT",
                    occurredAt: clock().toISOString(),
                    name: "Reunión",
                  }
                : s === "archived"
                  ? { id: key, name: "Sala", retiredAt: clock().toISOString() }
                  : row,
            ],
            nextCursor: null,
          });
          continue;
        }
        const retry = s === "retry" || s === "conflict",
          create = !key || retry,
          remove = ["removed", "linked", "busySeries"].includes(s);
        const sets: unknown[][] = [];
        if (!["invalid", "expired"].includes(s)) {
          sets.push(s === "noCalendar" ? [] : [{ id: actor }]);
          if (s !== "noCalendar") sets.push(...(s === "noLink" ? [[]] : link));
          if (!["denied", "revoked", "noLink", "noCalendar"].includes(s)) {
            sets.push(
              retry
                ? [
                    {
                      modality_id: key,
                      payload_digest: digest,
                      result_version: 1,
                    },
                  ]
                : [],
            );
            if (!retry) {
              if (create) sets.push(s === "duplicate" ? [{ id: sid }] : []);
              else {
                sets.push(
                  s === "missing"
                    ? []
                    : [
                        {
                          name: "Sala",
                          version: s === "stale" ? 2 : 1,
                          retired_at: s === "retired" ? clock() : null,
                        },
                      ],
                );
                if (remove) {
                  sets.push([{ present: s === "linked" }]);
                  if (s !== "linked")
                    sets.push(s === "busySeries" ? Array(501).fill({}) : []);
                } else if (["edited", "duplicateEdit"].includes(s))
                  sets.push(s === "duplicateEdit" ? [{ id: actor }] : []);
              }
            }
          }
        }
        const { db, done, write } = synthetic(s, ...sets);
        database = db;
        const res = await post(
          prefix +
            (create ? "/create" : "/" + key + (remove ? "/retire" : "/edit")),
          create
            ? {
                requestKey: sid,
                name:
                  s === "invalid" ? " " : s === "conflict" ? "Alterna" : "Sala",
              }
            : {
                requestKey: actor,
                baseVersion: 1,
                confirmed: true,
                ...(remove
                  ? {}
                  : { name: s === "unchanged" ? "Sala" : "Reunión" }),
              },
        );
        done();
        const expected =
          s === "invalid"
            ? 400
            : s === "revoked" || s === "expired"
              ? 401
              : ["noCalendar", "noLink", "missing"].includes(s)
                ? 404
                : ["linked", "denied", "busySeries"].includes(s)
                  ? 503
                  : s === "stale"
                    ? 412
                    : s === "created"
                      ? 201
                      : ["retry", "edited", "removed"].includes(s)
                        ? 200
                        : 409;
        expect(res.status).toBe(expected);
        if (expected >= 400) expect(await res.text()).toBe("");
        else {
          const data = await res.json();
          if (!key) {
            key = data.id;
            digest = String(write.mock.calls[1][5]);
            expect(key).toHaveLength(36);
          }
          expect(data).toEqual({ id: key, version: create ? 1 : 2 });
        }
        expect(write).toHaveBeenCalledTimes(expected >= 400 || retry ? 0 : 3);
      }
    });
  }
