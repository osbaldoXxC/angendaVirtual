import { expect, it, vi, afterAll, beforeAll } from "vitest";
import { once } from "node:events";
import express from "express";
const id = "00000000-0000-4000-8000-000000000001",
  origin = "https://agenda.example.invalid",
  token = "A".repeat(43);
const headers = {
  Origin: origin,
  Cookie: "__Host-agenda_access=" + token,
  "X-Agenda-CSRF": "1",
  "Content-Type": "application/json",
};
const channel = { kind: "web" as const, origin },
  clock = () => new Date("2026-06-01T12:00:00Z");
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

import traces from "../../../docs/operacion/evidencias/I02/T-030d/sessions.json";
import { request } from "node:http";
import { createSessionRouter } from "../src/session-http.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { digestRefreshToken } from "../src/refresh-token.js";
import { holdRpoWriteAuthority } from "../src/rpo-write-authority.js";
vi.mock("../src/rpo-write-authority.js", () => ({
  holdRpoWriteAuthority: vi.fn(),
}));
const query = vi.fn(),
  write = vi.fn(),
  updateMany = vi.fn(),
  create = vi.fn(),
  update = vi.fn(),
  findMany = vi.fn();
const tx = {
  $queryRaw: query,
  $executeRaw: write,
  authSession: { updateMany, create, findMany },
  refreshToken: { create, update },
};
const prisma = {
  $transaction: async (work: (tx: unknown) => unknown) => work(tx),
} as never;
for (const mobile of [false, true])
  app.use(
    mobile ? "/mobile" : "/web",
    createSessionRouter({
      channel: mobile ? { kind: "mobile" } : channel,
      prisma,
      clock,
    }),
  );
for (const mobile of [false, true])
  for (const [name, trace] of Object.entries(traces))
    it((mobile ? "mobile " : "web ") + name, async () => {
      let sid = "",
        access = "",
        refresh = "";
      for (const [, s] of trace) {
        vi.resetAllMocks();
        vi.mocked(holdRpoWriteAuthority).mockResolvedValue(s !== "denied");
        updateMany.mockResolvedValue({ count: 1 });
        if (!sid) {
          query
            .mockResolvedValueOnce(s === "unknown" ? [] : [{ id }])
            .mockResolvedValueOnce([{ count: s === "selection" ? 5 : 0 }]);
          const result = await issueAuthenticatedSession(
            tx as never,
            id,
            s === "invalidSelection" ? id : null,
            clock(),
          );
          if (s !== "issued") {
            expect(result.status).toBe(
              s === "unknown"
                ? "unknown-user"
                : s === "selection"
                  ? "selection-required"
                  : "invalid-selection",
            );
            expect(create).not.toHaveBeenCalled();
            continue;
          }
          if (result.status !== "issued") throw Error(result.status);
          sid = result.sessionId;
          access = result.accessToken;
          refresh = result.refreshToken;
          expect(create).toHaveBeenCalledTimes(2);
          expect(create.mock.calls[1][0].data.digest).toBe(
            digestRefreshToken(refresh),
          );
          continue;
        }
        const rotate = [
            "rotation",
            "replay",
            "expired",
            "missing",
            "badRefresh",
          ].includes(s),
          usingRefresh = rotate || s === "logout";
        const list = [
            "list",
            "ambiguous",
            "failed",
            "lost",
            "revoked",
          ].includes(s),
          label = ["label", "invalidLabel", "denied"].includes(s);
        const path = rotate
          ? "/refresh"
          : s === "logout"
            ? "/logout"
            : list
              ? "/sessions"
              : label
                ? "/sessions/current/label"
                : s === "others"
                  ? "/sessions/revoke-others"
                  : "/sessions/" + (s === "self" ? sid : id) + "/revoke";
        const cookies =
          "__Host-agenda_access=" +
          access +
          "; __Host-agenda_refresh=" +
          refresh;
        const auth = mobile
          ? usingRefresh
            ? {}
            : {
                Authorization:
                  s === "ambiguous" ? "Basic x" : "Bearer " + access,
              }
          : {
              ...headers,
              Cookie:
                cookies +
                (s === "ambiguous" ? "; __Host-agenda_access=" + access : ""),
            };
        const data =
          s === "badRefresh"
            ? { bad: true }
            : usingRefresh && mobile
              ? { refreshToken: refresh }
              : label
                ? { label: s === "invalidLabel" ? "  " : "  Tablet  " }
                : {};
        const sessions = [{ id: sid, deviceLabel: "Tablet" }];
        findMany.mockResolvedValue(sessions);
        let count = 0;
        query.mockImplementation(async (parts: TemplateStringsArray) => {
          if (s === "failed") throw Error("outage");
          if (usingRefresh)
            return ++count === 1
              ? s === "missing"
                ? []
                : [
                    {
                      session_id: sid,
                      id,
                      consumed_at: s === "replay" ? clock() : null,
                    },
                  ]
              : [
                  {
                    id: sid,
                    expires_at: new Date(
                      clock().getTime() + (s === "expired" ? 0 : 100000),
                    ),
                    revoked_at: null,
                  },
                ];
          if (parts.join(" ").trim().startsWith("UPDATE auth_sessions")) {
            count++;
            if (s === "revoked" || (s === "lost" && count === 2)) return [];
          }
          return [{ id: sid, user_id: id }];
        });
        const res = await new Promise<{
          code: number | undefined;
          body: string;
          cookies: string[];
        }>((resolve, reject) => {
          const req = request(
            base + (mobile ? "/mobile" : "/web") + path,
            {
              method: list ? "GET" : "POST",
              headers: { "Content-Type": "application/json", ...auth },
            },
            (r) => {
              let body = "";
              r.setEncoding("utf8");
              r.on("data", (b) => (body += b));
              r.on("end", () =>
                resolve({
                  code: r.statusCode,
                  body,
                  cookies: r.headers["set-cookie"] ?? [],
                }),
              );
            },
          );
          req.on("error", reject);
          req.end(list ? undefined : JSON.stringify(data));
        });
        const expected = [
          "replay",
          "ambiguous",
          "missing",
          "expired",
          "lost",
          "revoked",
        ].includes(s)
          ? 401
          : s === "invalidLabel" || s === "badRefresh"
            ? 400
            : s === "failed" || s === "denied"
              ? 503
              : s === "list" || (s === "rotation" && mobile)
                ? 200
                : 204;
        expect(res.code).toBe(expected);
        if (expected !== 200) expect(res.body).toBe("");
        if (!mobile && ["self", "logout", "rotation"].includes(s)) {
          expect(res.cookies).toHaveLength(2);
          for (const c of res.cookies) {
            expect(c).toContain("HttpOnly");
            expect(c).toContain("Secure");
            expect(c).toContain("SameSite=Strict");
            if (s !== "rotation")
              expect(c).toContain("Expires=Thu, 01 Jan 1970");
          }
        } else expect(res.cookies).toEqual([]);
        if (s === "list")
          expect(JSON.parse(res.body)).toEqual({
            sessions,
            currentSessionId: sid,
          });
        if (s === "rotation") {
          expect(update).toHaveBeenCalledWith({
            where: { id },
            data: { consumedAt: clock() },
          });
          const next = mobile
            ? JSON.parse(res.body).refreshToken
            : res.cookies[1].split(";")[0].split("=")[1];
          expect(next).not.toBe(refresh);
          expect(create.mock.calls[0][0].data.digest).toBe(
            digestRefreshToken(next),
          );
        }
        if (s === "replay")
          expect(updateMany).toHaveBeenCalledWith({
            where: { id: sid, revokedAt: null },
            data: { revokedAt: clock() },
          });
        if (s === "label")
          expect(write.mock.calls[0].slice(1)).toEqual(["Tablet", sid, id]);
        if (s === "self" || s === "foreign")
          expect(updateMany.mock.calls[0][0].where).toEqual({
            id: s === "self" ? sid : id,
            userId: id,
            revokedAt: null,
          });
        if (s === "logout" || s === "others")
          expect(write.mock.calls[0]).toContain(sid);
        if (expected >= 400 && s !== "replay") {
          expect(write).not.toHaveBeenCalled();
          expect(updateMany).not.toHaveBeenCalled();
        }
      }
    });
