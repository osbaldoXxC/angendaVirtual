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
const post = (path: string, body: unknown = {}) =>
  fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) });
import traces from "../../../docs/operacion/evidencias/I02/T-030d/login.json";
import { randomBytes } from "node:crypto";
import { createConnectedLoginRouter } from "../src/login-service-http.js";
import * as hash from "../src/password-hash.js";
const challenge = {
  create: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
};
const query = vi.fn(),
  write = vi.fn(),
  provider = vi.fn(),
  admit = vi.fn(),
  reserve = vi.fn(),
  lookup = vi.fn(),
  issue = vi.fn();
const events = {
  findUnique: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
};
const activeSessions = [{ id, deviceLabel: "Equipo de prueba" }];
const tx = {
  $queryRaw: query,
  $executeRaw: write,
  loginChallenge: challenge,
  loginResendEvent: events,
  authSession: { create: issue, findMany: async () => activeSessions },
  refreshToken: { create: vi.fn() },
};
const prisma = {
  $transaction: async (work: (tx: unknown) => unknown) => work(tx),
  userCredential: { findUnique: lookup },
  loginChallenge: { findFirst: vi.fn() },
  loginResendEvent: events,
};
let now = clock();
app.use(
  createConnectedLoginRouter({
    prisma: prisma as never,
    channel,
    hmacKey: randomBytes(32),
    issuanceIpKey: randomBytes(32),
    provider,
    admitResend: admit,
    reserveAdmission: reserve,
    clock: () => now,
  }),
);
for (const [name, trace] of Object.entries(traces))
  it(name, async () => {
    vi.resetAllMocks();
    now = clock();
    const verify = vi
      .spyOn(hash, "verifyPasswordBytes")
      .mockResolvedValue(true);
    const dummy = vi
      .spyOn(hash, "hashPasswordBytes")
      .mockResolvedValue("synthetic");
    let proof: { challengeId: string; attemptToken: string } | undefined;
    const credential = {
      userId: id,
      passwordHash: "stub",
      localPart: "test",
      domainAscii: "example.invalid",
      verifiedAt: clock(),
    };
    try {
      for (const [, s] of trace) {
        if (!proof) {
          if (s === "admissionError")
            reserve.mockRejectedValue(Error("offline"));
          else reserve.mockResolvedValue(s !== "limited");
          if (s === "failure") lookup.mockRejectedValue(Error("outage"));
          else lookup.mockResolvedValue(s === "absent" ? null : credential);
          verify.mockResolvedValue(s !== "wrongPassword");
          query
            .mockResolvedValueOnce([{ id }])
            .mockResolvedValueOnce([
              { passwordHash: s === "changed" ? "new" : "stub" },
            ]);
          challenge.findFirst.mockResolvedValue(s === "active" ? { id } : null);
          challenge.findMany
            .mockResolvedValueOnce(
              s === "userLimit" ? Array(5).fill({ id }) : [],
            )
            .mockResolvedValueOnce(
              Array(s === "ipShort" ? 20 : s === "ipLong" ? 60 : 0).fill({
                createdAt: now,
              }),
            );
          provider.mockResolvedValue("accepted");
          const res = await post("/login", {
            email: s === "malformed" ? "bad" : "test@example.invalid",
            password: s === "short" ? "x" : "Synthetic example only",
          });
          expect(res.status).toBe(
            s === "failure"
              ? 503
              : s === "malformed" || s === "short"
                ? 400
                : 202,
          );
          expect(res.headers.has("set-cookie")).toBe(false);
          if (res.status === 202) {
            const data = await res.json();
            expect(data).toEqual({
              challengeId: expect.any(String),
              attemptToken: expect.any(String),
            });
            expect(data.attemptToken).toHaveLength(43);
            if (s === "sent") {
              proof = data;
              expect(provider).toHaveBeenCalledOnce();
              expect(provider.mock.calls[0][0].idempotencyKey).toBe(
                data.challengeId,
              );
              expect(
                challenge.create.mock.calls[0][0].data.attemptDigest,
              ).not.toBe(data.attemptToken);
            }
          }
          if (s !== "sent") {
            expect(provider).not.toHaveBeenCalled();
            expect(challenge.create).not.toHaveBeenCalled();
          }
          if (s === "absent") expect(dummy).toHaveBeenCalledOnce();
          continue;
        }
        const row = {
          ...challenge.create.mock.calls[0][0].data,
          consumedAt: null,
          attemptCount: 0,
          ...challenge.update.mock.lastCall?.[0].data,
        };
        if (
          [
            "resent",
            "recent",
            "early",
            "quota",
            "duplicate",
            "unavailable",
            "providerError",
          ].includes(s)
        ) {
          if (s !== "early") now = new Date(clock().getTime() + 120000);
          prisma.loginChallenge.findFirst.mockResolvedValue({
            ...row,
            user: { credential },
            resendEvents: s === "duplicate" ? [{ id }] : [],
          });
          admit.mockResolvedValue(s !== "unavailable");
          events.findMany.mockResolvedValue(
            Array(s === "quota" ? 3 : s === "recent" ? 1 : 0).fill({
              reservedAt: now,
            }),
          );
          query.mockImplementation(async (parts: TemplateStringsArray) => {
            const sql = parts.join(" ");
            if (sql.includes("FROM login_resend_events"))
              return [
                { ...events.create.mock.calls[0][0].data, status: "RESERVED" },
              ];
            if (sql.includes("FROM login_challenges"))
              return [{ ...row, ...challenge.update.mock.lastCall?.[0].data }];
            return [credential];
          });
          if (s === "providerError")
            provider.mockRejectedValueOnce(Error("failed"));
          const res = await post("/login/resend", { ...proof, requestId: id });
          expect(res.status).toBe(202);
          expect(await res.text()).toBe("");
          if (s === "resent" || s === "providerError") {
            expect(provider).toHaveBeenCalledTimes(2);
            expect(events.updateMany.mock.calls[0][0].data.status).toBe(
              s === "resent" ? "PROVIDER_ACCEPTED" : "PROVIDER_FAILED",
            );
          } else expect(provider).toHaveBeenCalledOnce();
          continue;
        }
        const code = provider.mock.lastCall![0].code;
        const selected = s === "chosen" || s === "invalidSelection";
        const results = [
          [{ user_id: id }],
          [{ id }],
          [
            {
              user_id: id,
              attempt_digest: row.attemptDigest,
              code_digest: row.codeDigest,
              attempt_count: 0,
              expires_at: s === "expired" ? now : row.expiresAt,
              consumed_at: null,
            },
          ],
          [{ user_id: id }],
          [{ id }],
          [{ count: s === "select" || s === "chosen" ? 5 : 0 }],
          [{ id }],
          [{ id }],
        ];
        query.mockImplementation(async () => results.shift());
        challenge.updateMany.mockResolvedValue({ count: 1 });
        write.mockClear();
        const res = await post("/login/verify", {
          ...proof,
          code:
            s === "badCode"
              ? code === "AAAAAAAA"
                ? "BBBBBBBB"
                : "AAAAAAAA"
              : code,
          ...(selected ? { selectedSessionId: id } : {}),
        });
        const expected =
          s === "badCode" || s === "expired"
            ? 401
            : s === "select" || s === "invalidSelection"
              ? 409
              : 204;
        expect(res.status).toBe(expected);
        expect(res.headers.getSetCookie()).toHaveLength(
          expected === 204 ? 2 : 0,
        );
        if (s === "select") {
          expect(await res.json()).toEqual({
            status: "selection-required",
            sessions: activeSessions,
          });
          expect(challenge.updateMany.mock.calls[0][0].data).toEqual({
            consumedAt: null,
          });
        }
        if (s === "badCode")
          expect(write.mock.calls[0][0].join(" ")).toContain(
            "attempt_count + 1",
          );
        expect(issue).toHaveBeenCalledTimes(expected === 204 ? 1 : 0);
      }
    } finally {
      vi.restoreAllMocks();
    }
  });
