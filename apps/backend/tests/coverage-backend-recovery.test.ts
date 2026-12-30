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
import traces from "../../../docs/operacion/evidencias/I02/T-030d/recovery.json";
import { randomBytes } from "node:crypto";
import { createRecoveryReauthService } from "../src/recovery-reauth.js";
import { createRecoveryRouter } from "../src/recovery-http.js";
import * as hash from "../src/password-hash.js";
import { digestRecoveryCode } from "../src/recovery-codes.js";
const sid = "00000000-0000-4000-8000-000000000002",
  password = "Synthetic example only";
const candidate = {
  id: sid,
  userId: id,
  revokedAt: null,
  accessExpiresAt: new Date(clock().getTime() + 900000),
  expiresAt: new Date(clock().getTime() + 86400000),
};
const credential = {
  localPart: "test",
  domainAscii: "example.invalid",
  passwordHash: "stub",
  verifiedAt: clock(),
};
const lookup = vi.fn(),
  query = vi.fn(),
  write = vi.fn(),
  find = vi.fn(),
  provider = vi.fn(),
  admit = vi.fn(),
  passwordRecovery = vi.fn();
const codeStore = {
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  createMany: vi.fn(),
};
const user = { findUniqueOrThrow: vi.fn(), updateMany: vi.fn() };
const challenge = {
  findFirst: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
};
const resend = { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn() };
const tx = {
  authSession: { findUniqueOrThrow: async () => candidate },
  recoveryRegenerationChallenge: challenge,
  recoveryRegenerationResendEvent: resend,
  user,
  recoveryCode: codeStore,
  $queryRaw: query,
  $executeRaw: write,
};
const prisma = {
  authSession: { findMany: lookup },
  userCredential: { findUnique: find },
  recoveryRegenerationChallenge: { findFirst: vi.fn() },
  $transaction: async (work: (x: unknown) => unknown) => work(tx),
};
let now = clock();
const reauth = createRecoveryReauthService({
  prisma: prisma as never,
  provider,
  admit,
  clock: () => now,
  hmacKey: randomBytes(32),
});
app.use(
  createRecoveryRouter({
    prisma: prisma as never,
    channel,
    clock,
    reauth,
    passwordRecovery,
  }),
);
for (const [name, trace] of Object.entries(traces))
  it(name, async () => {
    vi.resetAllMocks();
    now = clock();
    const verify = vi
      .spyOn(hash, "verifyPasswordBytes")
      .mockResolvedValue(true);
    let info: Record<string, unknown> = {},
      proof = "",
      challengeId = "";
    const start = { password, requestId: id };
    try {
      for (const [, s] of trace) {
        lookup.mockResolvedValue(
          s === "missing"
            ? []
            : s === "duplicate"
              ? [candidate, candidate]
              : [candidate],
        );
        find.mockResolvedValue(s === "noCredential" ? null : credential);
        if (s === "unavailable") admit.mockRejectedValue(Error("outage"));
        else admit.mockResolvedValue(s !== "denied");
        verify.mockResolvedValue(s !== "incorrect");
        query.mockImplementation(async (parts: TemplateStringsArray) => {
          const sql = parts.join("?").trim();
          if (sql.includes("FROM users"))
            return [
              { id, initialIssuedAt: s === "noHistory" ? null : clock() },
            ];
          if (
            sql.includes("FROM auth_sessions") ||
            sql.startsWith("UPDATE auth_sessions")
          )
            return s === "invalidated" ? [] : [{ id: sid, user_id: id }];
          if (sql.includes("FROM user_credentials"))
            return [
              {
                ...credential,
                passwordHash: s === "changed" ? "updated" : "stub",
              },
            ];
          if (sql.includes("FROM recovery_reauth_start_receipts"))
            return s === "repeated" || s === "expired"
              ? [{ challenge_id: challengeId }]
              : [];
          if (sql.includes("FROM recovery_regeneration_challenges"))
            return [{ ...info }];
          if (sql.includes("FROM recovery_codes")) return [];
          throw Error("unexpected query " + sql.slice(0, 48));
        });
        user.findUniqueOrThrow.mockResolvedValue({
          recoveryInitialIssuedAt: ["status", "again"].includes(s)
            ? clock()
            : null,
        });
        codeStore.findFirst.mockResolvedValue(
          s === "historical" ? { id } : null,
        );
        if (["password", "badPassword", "failedMail"].includes(s)) {
          if (s === "failedMail")
            passwordRecovery.mockRejectedValue(Error("offline"));
          const res = await post("/password/recover", {
            email: "test@example.invalid",
            password: s === "badPassword" ? "short" : password,
            code: "A".repeat(32),
          });
          expect(res.status).toBe(
            s === "password" ? 202 : s === "badPassword" ? 400 : 503,
          );
          expect(await res.text()).toBe("");
          expect(passwordRecovery).toHaveBeenCalledTimes(
            s === "badPassword" ? 0 : 1,
          );
          continue;
        }
        if (s === "fresh" || s === "status") {
          const res = await fetch(base + "/recovery-codes/status", { headers });
          expect(res.status).toBe(200);
          expect(await res.json()).toEqual({ initialized: s === "status" });
          continue;
        }
        if (
          [
            "again",
            "historical",
            "initialized",
            "regenerated",
            "consumed",
            "timeout",
          ].includes(s)
        ) {
          const initial = ["again", "historical", "initialized"].includes(s);
          if (s === "timeout") now = new Date(clock().getTime() + 300000);
          const res = await post(
            "/recovery-codes/" + (initial ? "initialize" : "regenerate"),
            initial ? {} : { proof },
          );
          if (s === "initialized" || s === "regenerated") {
            expect(res.status).toBe(initial ? 201 : 200);
            const { codes } = await res.json();
            expect(new Set(codes).size).toBe(10);
            expect(
              codeStore.createMany.mock.calls[0][0].data.map(
                (x: { digest: string }) => x.digest,
              ),
            ).toEqual(codes.map(digestRecoveryCode));
            if (!initial) {
              expect(codeStore.updateMany).toHaveBeenCalledOnce();
              info.proofConsumedAt = now;
              expect(challenge.updateMany).toHaveBeenCalledOnce();
            }
          } else {
            expect(res.status).toBe(initial ? 409 : 401);
            expect(await res.text()).toBe("");
            expect(codeStore.createMany).toHaveBeenCalledTimes(
              s === "timeout" ? 0 : 1,
            );
          }
          continue;
        }
        if (["early", "resend", "limit", "retry"].includes(s)) {
          prisma.recoveryRegenerationChallenge.findFirst.mockResolvedValue({
            id: challengeId,
            resendEvents: s === "retry" ? [{ id }] : [],
          });
          resend.findMany.mockResolvedValue(
            s === "limit" ? Array(3).fill({ reservedAt: clock() }) : [],
          );
          if (s !== "early") now = new Date(clock().getTime() + 120000);
          const res = await post("/reauth/resend", {
            challengeId,
            requestId: sid,
          });
          expect(res.status).toBe(202);
          expect(provider).toHaveBeenCalledTimes(s === "resend" ? 2 : 1);
          expect(resend.create).toHaveBeenCalledTimes(s === "resend" ? 1 : 0);
          continue;
        }
        if (s === "wrong" || s === "verified" || s === "exhausted") {
          const code = provider.mock.calls[0][0].code;
          if (s === "exhausted") info.attemptCount = 5;
          const res = await post("/reauth/verify", {
            challengeId,
            code:
              s === "wrong"
                ? code === "AAAAAAAA"
                  ? "BBBBBBBB"
                  : "AAAAAAAA"
                : code,
          });
          if (s === "verified") {
            expect(res.status).toBe(200);
            proof = (await res.json()).proof;
            expect(proof).toHaveLength(43);
            Object.assign(info, challenge.update.mock.calls[0][0].data);
          } else {
            expect(res.status).toBe(401);
            expect(challenge.update).toHaveBeenCalledTimes(
              s === "wrong" ? 1 : 0,
            );
          }
          continue;
        }
        if (s === "expired") now = new Date(clock().getTime() + 600000);
        if (s === "existing" || s === "foreign")
          challenge.findFirst.mockResolvedValue({
            id: challengeId,
            sessionId: s === "existing" ? sid : id,
          });
        const res = await post(
          "/reauth/start",
          s === "malformed"
            ? {}
            : {
                ...start,
                password: s === "invalidPassword" ? "short" : password,
                requestId: s === "existing" || s === "foreign" ? sid : id,
              },
        );
        if (s === "challenge") {
          expect(res.status).toBe(202);
          challengeId = (await res.json()).challengeId;
          info = {
            ...challenge.create.mock.calls[0][0].data,
            attemptCount: 0,
            invalidatedAt: null,
            proofIssuedAt: null,
            proofConsumedAt: null,
            proofExpiresAt: null,
          };
          expect(info.id).toBe(challengeId);
          expect(provider).toHaveBeenCalledOnce();
          expect(provider.mock.calls[0][0].idempotencyKey).toBe(challengeId);
        } else if (s === "repeated" || s === "existing") {
          expect(res.status).toBe(202);
          expect(await res.json()).toEqual({ challengeId });
          expect(provider).toHaveBeenCalledOnce();
        } else if (s === "expired") {
          expect(res.status).toBe(409);
          expect(await res.json()).toEqual({ code: "CHALLENGE_EXPIRED" });
        } else {
          expect(res.status).toBe(s === "malformed" ? 400 : 401);
          expect(provider).toHaveBeenCalledTimes(s === "foreign" ? 1 : 0);
        }
      }
    } finally {
      verify.mockRestore();
    }
  });
