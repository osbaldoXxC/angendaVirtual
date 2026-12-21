import { once } from "node:events";
import { afterAll, beforeAll, expect, vi } from "vitest";
import { createApplicationHttpApp } from "../src/application-http.js";
const id = "00000000-0000-4000-8000-000000000001",
  other = "00000000-0000-4000-8000-000000000002";
const origin = "https://agenda.example.invalid",
  token = "A".repeat(43),
  cookie = "__Host-agenda_access=" + token;
const clock = () => new Date("2026-06-01T12:00:00Z");
const calendar = vi.fn(async (): Promise<{ id: string } | null> => null);
const query = vi.fn(),
  transaction = vi.fn(async (work: (tx: unknown) => Promise<unknown>) =>
    work({ $queryRaw: query, calendar: { findUnique: calendar } }),
  );
const prisma = { $transaction: transaction };
import express from "express";
import { createCivilSeriesDraftRouter } from "../src/civil-series-drafts-http.js";
const app = express();
app.use(
  "/api/v1/lab",
  createCivilSeriesDraftRouter({
    prisma: prisma as unknown as import("@prisma/client").PrismaClient,
    clock,
    channel: { kind: "web", origin },
    localSeries: true,
  }),
);
app.use(
  createApplicationHttpApp({
    identity: {
      channel: { kind: "web", origin },
      login: {},
      sessions: { prisma, clock },
      recovery: {},
      registration: {},
    },
    appointments: { prisma, clock },
  } as unknown as Parameters<typeof createApplicationHttpApp>[0]),
);
let server: ReturnType<typeof app.listen>, base: string;
beforeAll(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("listener");
  base = "http://127.0.0.1:" + addr.port + "/api/v1/";
});
afterAll(async () => {
  server.close();
  await once(server, "close");
});
const headers = {
  Origin: origin,
  Cookie: cookie,
  "X-Agenda-CSRF": "1",
  "Content-Type": "application/json",
};
const post = (path: string, data: unknown) =>
  fetch(base + path, { method: "POST", headers, body: JSON.stringify(data) });
function session(mode: string, ...sets: unknown[][]) {
  let count = 0;
  transaction.mockClear();
  query.mockReset().mockImplementation((parts: TemplateStringsArray) => {
    const sql = parts.join("?").trim();
    if (mode === "outage") throw Error("private failure");
    if (sql.startsWith("SELECT id FROM auth_sessions"))
      return mode === "expired" ? [] : [{ id: other }];
    if (sql.startsWith("UPDATE auth_sessions")) {
      count++;
      return count > 1 && mode === "revoked"
        ? []
        : [{ user_id: id, id: other }];
    }
    if (!sets.length) throw Error("unexpected query");
    return sets.shift();
  });
  return () => {
    expect(sets).toEqual([]);
    if (mode === "revoked") expect(count).toBe(2);
  };
}
export {
  id,
  other,
  origin,
  token,
  cookie,
  query,
  transaction,
  base,
  post,
  headers,
  session,
  calendar,
  clock,
};
