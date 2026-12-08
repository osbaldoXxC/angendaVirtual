import { randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { completeLoginAndIssueSession } from "../src/complete-login.js";
import {
  createLoginHttpApp,
  type LoginHttpDependencies,
} from "../src/login-http.js";
import { createLoginResendService } from "../src/login-resend.js";
import { createLoginStartService } from "../src/login-start.js";
import { hashPasswordBytes } from "../src/password-hash.js";
import { createSessionHttpApp } from "../src/session-http.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database consent and DATABASE_URL are required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Integration tests require isolated local agenda_test");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const hmacKey = randomBytes(32);
const userIds: string[] = [];
const registrationEmails: Array<{ localPart: string; domainAscii: string }> =
  [];
const password = "Synthetic LOGIN password 93!";
const webOrigin = "https://agenda.example.invalid";

afterAll(async () => {
  if (registrationEmails.length > 0) {
    const registeredCredentials = await prisma.userCredential.findMany({
      where: { OR: registrationEmails },
      select: { userId: true },
    });
    userIds.push(...registeredCredentials.map(({ userId }) => userId));
    await prisma.registrationReservation.deleteMany({
      where: { OR: registrationEmails },
    });
  }
  await prisma.recoveryCode.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.loginResendEvent.deleteMany({
    where: { challenge: { userId: { in: userIds } } },
  });
  await prisma.loginChallenge.deleteMany({
    where: { userId: { in: userIds } },
  });
  const sessions = await prisma.authSession.findMany({
    where: { userId: { in: userIds } },
    select: { id: true },
  });
  await prisma.refreshToken.deleteMany({
    where: { sessionId: { in: sessions.map(({ id }) => id) } },
  });
  await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userCredential.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.calendar.deleteMany({ where: { ownerId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
  hmacKey.fill(0);
});

async function fixture(channel: "web" | "mobile" = "web", seed = true) {
  const userId = randomUUID();
  userIds.push(userId);
  const identity = {
    localPart: `http-login+${randomUUID()}`,
    domainAscii: "example.invalid",
  };
  const email = `${identity.localPart}@${identity.domainAscii}`;
  let now = new Date("2026-04-05T06:07:08.000Z");
  const mails: Array<{ code: string }> = [];
  const provider = vi.fn(async (mail: { code: string }) => {
    mails.push(mail);
    return "accepted" as const;
  });
  const start = createLoginStartService({
    prisma,
    reserveAdmission: vi.fn(async () => true),
    provider,
    hmacKey,
    clock: () => new Date(now),
    ...{ issuanceIpKey: randomBytes(32) },
  });
  const resend = createLoginResendService({
    prisma,
    provider,
    hmacKey,
    clock: () => new Date(now),
    admit: vi.fn(async () => true),
  });
  if (seed) {
    const passwordHash = await hashPasswordBytes(Buffer.from(password));
    await prisma.user.create({ data: { id: userId } });
    await prisma.userCredential.create({
      data: {
        userId,
        ...identity,
        passwordHash,
        verifiedAt: new Date(now.getTime() - 86_400_000),
      },
    });
  } else {
    registrationEmails.push(identity);
  }
  const login: LoginHttpDependencies = {
    start: start.start,
    resend: resend.resend,
    complete: (input) =>
      completeLoginAndIssueSession(
        prisma,
        input.challengeId,
        input.attemptToken,
        input.code,
        hmacKey,
        input.selectedSessionId,
        () => new Date(now),
      ),
    channel:
      channel === "web"
        ? { kind: "web", origin: webOrigin }
        : { kind: "mobile" },
  };
  return {
    app: createLoginHttpApp(login),
    login,
    userId,
    email,
    identity,
    mails,
    provider,
    clock: () => new Date(now),
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

async function withServer<T>(
  app: ReturnType<typeof createLoginHttpApp>,
  run: (base: string) => Promise<T>,
) {
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing loopback address");
    return await run(`http://127.0.0.1:${address.port}/api/v1/auth`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

const webPost = (base: string, route: string, body: unknown, headers = {}) =>
  fetch(`${base}/${route}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Origin: webOrigin,
      "X-Agenda-CSRF": "1",
      ...headers,
    },
    body: JSON.stringify(body),
  });
function mobilePost(
  base: string,
  route: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  const target = new URL(`${base}/${route}`);
  return new Promise<{
    status: number | undefined;
    headers: Headers;
    json: () => Promise<unknown>;
  }>((resolve, reject) => {
    const request = httpRequest(
      target,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          const responseHeaders = new Headers();
          for (const [name, value] of Object.entries(response.headers)) {
            if (Array.isArray(value)) {
              for (const entry of value) responseHeaders.append(name, entry);
            } else if (value !== undefined) {
              responseHeaders.set(name, value);
            }
          }
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: response.statusCode,
            headers: responseHeaders,
            json: async () => JSON.parse(text),
          });
        });
      },
    );
    request.on("error", reject);
    request.end(JSON.stringify(body));
  });
}

describe("LOGIN HTTP over synthetic PostgreSQL", () => {
  it("shows only eligible sessions after valid LOGIN and replaces only a selected own session", async () => {
    const f = await fixture();
    const other = await fixture();
    const now = f.clock();
    const sessionIds = Array.from({ length: 5 }, () => randomUUID());
    const otherSessionId = randomUUID();
    await prisma.authSession.createMany({
      data: [
        ...sessionIds.map((id) => ({ id, userId: f.userId })),
        { id: otherSessionId, userId: other.userId },
      ].map(({ id, userId }) => ({
        id,
        userId,
        refreshFamilyId: randomUUID(),
        accessTokenDigest: randomBytes(32).toString("hex"),
        accessIssuedAt: now,
        accessExpiresAt: new Date(now.getTime() + 60_000),
        createdAt: now,
        lastActivityAt: now,
        expiresAt: new Date(now.getTime() + 86_400_000),
      })),
    });
    await withServer(f.app, async (base) => {
      const started = await webPost(base, "login", {
        email: f.email,
        password,
      });
      expect(started.status).toBe(202);
      const proof = await started.json();
      const code = f.mails[0]!.code;
      const foreignProof = await webPost(base, "login/verify", {
        ...proof,
        attemptToken: randomBytes(32).toString("base64url"),
        code,
      });
      expect(foreignProof.status).toBe(401);
      expect(await foreignProof.text()).toBe("");
      expect(foreignProof.headers.get("set-cookie")).toBeNull();
      const wrongCode = `${code[0] === "A" ? "B" : "A"}${code.slice(1)}`;
      const denied = await webPost(base, "login/verify", {
        ...proof,
        code: wrongCode,
      });
      expect(denied.status).toBe(401);
      expect(await denied.text()).toBe("");
      const selection = await webPost(base, "login/verify", { ...proof, code });
      expect(selection.status).toBe(409);
      expect(selection.headers.get("set-cookie")).toBeNull();
      expect(selection.headers.get("cache-control")).toContain("no-store");
      const challenge = await prisma.loginChallenge.findUniqueOrThrow({
        where: { id: proof.challengeId },
      });
      expect(challenge.attemptCount).toBe(1);
      expect(challenge.consumedAt).toBeNull();
      const body = await selection.json();
      expect(body.status).toBe("selection-required");
      expect(
        body.sessions.map((session: { id: string }) => session.id).sort(),
      ).toEqual([...sessionIds].sort());
      for (const session of body.sessions) {
        expect(Object.keys(session).sort()).toEqual([
          "deviceLabel",
          "id",
          "lastActivityAt",
        ]);
      }
      const invalid = await webPost(base, "login/verify", {
        ...proof,
        code,
        selectedSessionId: otherSessionId,
      });
      expect(invalid.status).toBe(409);
      expect(await invalid.text()).toBe("");
      expect(invalid.headers.get("set-cookie")).toBeNull();
      expect(
        (
          await prisma.authSession.findUniqueOrThrow({
            where: { id: otherSessionId },
          })
        ).revokedAt,
      ).toBeNull();
      const verified = await webPost(base, "login/verify", {
        ...proof,
        code,
        selectedSessionId: sessionIds[0],
      });
      expect(verified.status).toBe(204);
      expect(verified.headers.getSetCookie()).toHaveLength(2);
      expect(
        await prisma.authSession.count({
          where: { userId: f.userId, revokedAt: null },
        }),
      ).toBe(5);
      expect(
        (
          await prisma.authSession.findUniqueOrThrow({
            where: { id: sessionIds[0] },
          })
        ).revokedAt,
      ).not.toBeNull();
    });
  });
  it("protects web origin and CSRF, and limits preflight to approved headers", async () => {
    const f = await fixture();
    await withServer(f.app, async (base) => {
      expect(
        (
          await fetch(`${base}/login`, {
            method: "OPTIONS",
            headers: {
              Origin: "https://attacker.example.invalid",
              "Access-Control-Request-Method": "POST",
              "Access-Control-Request-Headers": "content-type, x-agenda-csrf",
            },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fetch(`${base}/login?intent=login`, {
            method: "OPTIONS",
            headers: {
              Origin: webOrigin,
              "Access-Control-Request-Method": "POST",
              "Access-Control-Request-Headers": "content-type",
            },
          })
        ).status,
      ).toBe(400);
      const preflight = await fetch(`${base}/login`, {
        method: "OPTIONS",
        headers: {
          Origin: webOrigin,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type, x-agenda-csrf",
        },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe(
        webOrigin,
      );
      expect(preflight.headers.get("access-control-allow-credentials")).toBe(
        "true",
      );
      expect(preflight.headers.get("access-control-allow-methods")).toBe(
        "POST",
      );
      expect(
        (
          await fetch(`${base}/login`, {
            method: "OPTIONS",
            headers: {
              Origin: webOrigin,
              "Access-Control-Request-Method": "POST",
              "Access-Control-Request-Headers": "content-type, authorization",
            },
          })
        ).status,
      ).toBe(403);
      const wrongOrigin = await fetch(`${base}/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Origin: "https://attacker.example.invalid",
          "X-Agenda-CSRF": "1",
        },
        body: JSON.stringify({ email: f.email, password }),
      });
      expect(wrongOrigin.status).toBe(403);
      const missingCsrf = await fetch(`${base}/login`, {
        method: "POST",
        headers: { "content-type": "application/json", Origin: webOrigin },
        body: JSON.stringify({ email: f.email, password }),
      });
      expect(missingCsrf.status).toBe(403);
      expect(f.provider).not.toHaveBeenCalled();
    });
  });

  it("returns neutral start/resend responses and only secure cookies after valid OTP", async () => {
    const f = await fixture();
    await withServer(f.app, async (base) => {
      const unknown = await webPost(base, "login", {
        email: `missing+${randomUUID()}@example.invalid`,
        password,
      });
      const invalidPassword = await webPost(base, "login", {
        email: f.email,
        password: "Synthetic invalid LOGIN password 93!",
      });
      expect(unknown.status).toBe(202);
      expect(invalidPassword.status).toBe(202);
      const unknownBody = await unknown.json();
      const invalidPasswordBody = await invalidPassword.json();
      expect(Object.keys(unknownBody).sort()).toEqual([
        "attemptToken",
        "challengeId",
      ]);
      expect(Object.keys(invalidPasswordBody).sort()).toEqual([
        "attemptToken",
        "challengeId",
      ]);
      expect(unknown.headers.get("cache-control")).toContain("no-store");
      expect(unknown.headers.get("etag")).toBeNull();
      expect(unknown.headers.get("set-cookie")).toBeNull();
      expect(f.provider).not.toHaveBeenCalled();

      const start = await webPost(base, "login", { email: f.email, password });
      expect(start.status).toBe(202);
      const attempt = await start.json();
      const challenge = await prisma.loginChallenge.findUniqueOrThrow({
        where: { id: attempt.challengeId },
      });
      expect(challenge.attemptDigest).not.toBe(attempt.attemptToken);
      expect(challenge.codeDigest).not.toBe(f.mails[0]!.code);

      const proof = {
        challengeId: attempt.challengeId,
        attemptToken: attempt.attemptToken,
      };
      const resendEarly = await webPost(base, "login/resend", {
        ...proof,
        requestId: randomUUID(),
      });
      expect(resendEarly.status).toBe(202);
      f.advance(120_000);
      const resend = await webPost(base, "login/resend", {
        ...proof,
        requestId: randomUUID(),
      });
      expect(resend.status).toBe(202);
      expect(resend.headers.get("cache-control")).toContain("no-store");
      expect(resend.headers.get("set-cookie")).toBeNull();
      expect(f.mails).toHaveLength(2);

      const invalid = await webPost(base, "login/verify", {
        ...proof,
        code: "ABCDEFGH",
      });
      expect(invalid.status).toBe(401);
      expect(invalid.headers.get("set-cookie")).toBeNull();
      expect(invalid.headers.get("cache-control")).toContain("no-store");
      expect(
        await prisma.authSession.count({ where: { userId: f.userId } }),
      ).toBe(0);
      const deliveredCode = f.mails[1]!.code;
      const wrongCode = `${deliveredCode[0] === "A" ? "B" : "A"}${deliveredCode.slice(1)}`;
      const failedOtp = await webPost(base, "login/verify", {
        ...proof,
        code: wrongCode,
      });
      expect(failedOtp.status).toBe(401);
      expect(failedOtp.headers.get("set-cookie")).toBeNull();
      expect(
        await prisma.authSession.count({ where: { userId: f.userId } }),
      ).toBe(0);

      const verified = await webPost(base, "login/verify", {
        ...proof,
        code: f.mails[1]!.code,
      });
      expect(verified.status).toBe(204);
      expect(verified.headers.get("cache-control")).toContain("no-store");
      expect(verified.headers.get("etag")).toBeNull();
      const cookies = verified.headers.getSetCookie();
      expect(cookies).toHaveLength(2);
      expect(cookies[0]).toContain("__Host-agenda_access=");
      expect(cookies[1]).toContain("__Host-agenda_refresh=");
      for (const cookie of cookies) {
        expect(cookie).toContain("HttpOnly");
        expect(cookie).toContain("Secure");
        expect(cookie).toContain("SameSite=Strict");
        expect(cookie).toContain("Path=/");
        expect(cookie).not.toContain("Domain=");
      }
      expect(
        await prisma.authSession.count({ where: { userId: f.userId } }),
      ).toBe(1);
      expect(
        await prisma.refreshToken.count({
          where: { session: { userId: f.userId } },
        }),
      ).toBe(1);
      expect(
        await prisma.loginChallenge.count({
          where: { id: attempt.challengeId, consumedAt: { not: null } },
        }),
      ).toBe(1);
    });
  });

  it("registers an account and delivers initial recovery codes once after a complete web LOGIN", async () => {
    const f = await fixture("web", false);
    const dependencies = {
      login: f.login,
      registration: {
        prisma,
        provider: f.provider,
        readVerifiedRange: async () => `${"A".repeat(35)}:1`,
        hmacKey,
        clock: f.clock,
      },
      recovery: { prisma, clock: f.clock },
    };
    const app = createSessionHttpApp({
      ...dependencies,
      channel: f.login.channel,
    });
    const initializeRoute = "recovery-codes/initialize";

    const mobileApp = createSessionHttpApp({
      ...dependencies,
      channel: { kind: "mobile" },
    });
    await withServer(mobileApp, async (base) => {
      const preflight = await fetch(`${base}/register`, {
        method: "OPTIONS",
        headers: {
          Origin: webOrigin,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type",
        },
      });
      expect(preflight.status).toBe(403);
      expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
    });

    await withServer(app, async (base) => {
      for (const route of ["register", "email/resend", "email/verify"]) {
        const preflight = await fetch(`${base}/${route}`, {
          method: "OPTIONS",
          headers: {
            Origin: webOrigin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type, x-agenda-csrf",
          },
        });
        expect(preflight.status).toBe(204);
        expect(preflight.headers.get("access-control-allow-origin")).toBe(
          webOrigin,
        );
        expect(preflight.headers.get("access-control-allow-methods")).toBe(
          "POST",
        );
        expect(preflight.headers.get("access-control-allow-credentials")).toBe(
          "true",
        );
      }

      const registered = await webPost(base, "register", { email: f.email });
      expect(registered.status).toBe(202);
      expect(registered.headers.get("access-control-allow-origin")).toBe(
        webOrigin,
      );
      expect(registered.headers.getSetCookie()).toEqual([]);
      expect(f.mails).toHaveLength(1);
      const registrationCode = f.mails.shift()!.code;
      const emailVerified = await webPost(base, "email/verify", {
        email: f.email,
        code: registrationCode,
        password,
      });
      expect(emailVerified.status).toBe(204);
      expect(emailVerified.headers.getSetCookie()).toEqual([]);
      const { userId } = await prisma.userCredential.findUniqueOrThrow({
        where: { localPart_domainAscii: f.identity },
        select: { userId: true },
      });

      const started = await webPost(base, "login", {
        email: f.email,
        password,
      });
      expect(started.status).toBe(202);
      expect(started.headers.getSetCookie()).toEqual([]);
      const attempt = (await started.json()) as {
        challengeId: string;
        attemptToken: string;
      };
      expect(f.mails).toHaveLength(1);

      const beforeLogin = await webPost(base, initializeRoute, {});
      expect(beforeLogin.status).toBe(401);

      const verified = await webPost(base, "login/verify", {
        ...attempt,
        code: f.mails[0]!.code,
      });
      expect(verified.status).toBe(204);
      const accessCookie = verified.headers
        .getSetCookie()
        .find((cookie) => cookie.startsWith("__Host-agenda_access="))
        ?.split(";", 1)[0];
      if (!accessCookie)
        throw new Error("LOGIN did not issue an access cookie");

      const codeCount = () => prisma.recoveryCode.count({ where: { userId } });
      expect(await codeCount()).toBe(0);

      const initialized = await webPost(
        base,
        initializeRoute,
        {},
        {
          Cookie: accessCookie,
        },
      );
      expect(initialized.status).toBe(201);
      const { codes } = (await initialized.json()) as { codes: string[] };
      expect(codes).toHaveLength(10);
      expect(new Set(codes).size).toBe(10);

      const repeated = await webPost(
        base,
        initializeRoute,
        {},
        {
          Cookie: accessCookie,
        },
      );
      expect(repeated.status).toBe(409);
      expect(await repeated.text()).toBe("");
      expect(await codeCount()).toBe(10);
    });
  });

  it("rejects query strings, unsupported media/encoding, malformed JSON and extra fields without side effects", async () => {
    const f = await fixture();
    await withServer(f.app, async (base) => {
      const query = await webPost(base, "login?intent=login", {
        email: f.email,
        password,
      });
      const unsupportedType = await fetch(`${base}/login`, {
        method: "POST",
        headers: {
          "content-type": "text/plain",
          Origin: webOrigin,
          "X-Agenda-CSRF": "1",
        },
        body: JSON.stringify({ email: f.email, password }),
      });
      const unsupportedEncoding = await fetch(`${base}/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-encoding": "gzip",
          Origin: webOrigin,
          "X-Agenda-CSRF": "1",
        },
        body: "synthetic invalid compressed body",
      });
      const malformedJson = await fetch(`${base}/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Origin: webOrigin,
          "X-Agenda-CSRF": "1",
        },
        body: "{",
      });
      const extraField = await webPost(base, "login", {
        email: f.email,
        password,
        unexpected: true,
      });
      const oversized = await webPost(base, "login", {
        email: f.email,
        password: "x".repeat(33_000),
      });

      expect(query.status).toBe(400);
      expect(unsupportedType.status).toBe(415);
      expect(unsupportedEncoding.status).toBe(415);
      expect(malformedJson.status).toBe(400);
      expect(extraField.status).toBe(400);
      expect(oversized.status).toBe(413);
      for (const response of [
        query,
        unsupportedType,
        unsupportedEncoding,
        malformedJson,
        extraField,
        oversized,
      ]) {
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect(response.headers.get("set-cookie")).toBeNull();
      }
      expect(f.provider).not.toHaveBeenCalled();
      expect(
        await prisma.loginChallenge.count({ where: { userId: f.userId } }),
      ).toBe(0);
      expect(
        await prisma.authSession.count({ where: { userId: f.userId } }),
      ).toBe(0);
    });
  });

  it("rejects browser signals for mobile and returns tokens only after OTP", async () => {
    const f = await fixture("mobile");
    await withServer(f.app, async (base) => {
      for (const headers of [
        { Origin: webOrigin },
        { Cookie: "session=synthetic" },
        { "Sec-Fetch-Site": "same-origin" },
      ]) {
        expect(
          (
            await mobilePost(
              base,
              "login",
              { email: f.email, password },
              headers,
            )
          ).status,
        ).toBe(403);
      }
      expect(f.provider).not.toHaveBeenCalled();
      expect(
        (
          await fetch(`${base}/login`, {
            method: "OPTIONS",
            headers: { "Access-Control-Request-Method": "POST" },
          })
        ).status,
      ).toBe(403);
      const start = await mobilePost(base, "login", {
        email: f.email,
        password,
      });
      expect(start.status).toBe(202);
      expect(start.headers.get("set-cookie")).toBeNull();
      const attempt = await start.json();
      const verify = await mobilePost(base, "login/verify", {
        challengeId: attempt.challengeId,
        attemptToken: attempt.attemptToken,
        code: f.mails[0]!.code,
      });
      expect(verify.status).toBe(200);
      expect(verify.headers.get("cache-control")).toContain("no-store");
      expect(verify.headers.get("set-cookie")).toBeNull();
      const issued = await verify.json();
      expect(typeof issued.accessToken).toBe("string");
      expect(typeof issued.refreshToken).toBe("string");
      expect(issued).toEqual({
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
      });
      expect(issued.accessToken).not.toBe(attempt.attemptToken);
      expect(
        await prisma.authSession.count({ where: { userId: f.userId } }),
      ).toBe(1);
    });
  });
});
