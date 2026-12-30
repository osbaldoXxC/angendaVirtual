import { randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { completeLoginAndIssueSession } from "../src/complete-login.js";
import { digestLoginCode, generateLoginCode } from "../src/login-code.js";
import { createRecoveryHttpApp } from "../src/recovery-http.js";
import { createIdentityHttpApp } from "../src/identity-http.js";
import { createLoginResendService } from "../src/login-resend.js";
import { createLoginStartService } from "../src/login-start.js";
import { parseRegistrationEmail } from "../src/registration-email-input.js";
import { createRegistrationService } from "../src/registration-service.js";
import { createPasswordRecoveryService } from "../src/password-recovery.js";
import { createRecoveryReauthService } from "../src/recovery-reauth.js";
import { digestRecoveryCode } from "../src/recovery-codes.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("Synthetic database consent and DATABASE_URL are required");
}
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test") {
  throw new Error(
    "Integration tests require the isolated local agenda_test database",
  );
}
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const hmacKey = randomBytes(32);
const userIds: string[] = [];
const registrationLocals: string[] = [];
const webOrigin = "https://agenda.example.invalid";

afterAll(async () => {
  await prisma.recoveryReauthStartReceipt.deleteMany({
    where: { session: { userId: { in: userIds } } },
  });
  await prisma.recoveryRegenerationChallenge.deleteMany({
    where: { session: { userId: { in: userIds } } },
  });
  await prisma.recoveryCode.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.loginChallenge.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.refreshToken.deleteMany({
    where: { session: { userId: { in: userIds } } },
  });
  await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userCredential.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.calendar.deleteMany({ where: { ownerId: { in: userIds } } });
  await prisma.registrationReservation.deleteMany({
    where: {
      domainAscii: "example.invalid",
      localPart: { in: registrationLocals },
    },
  });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
  hmacKey.fill(0);
});

async function fixture(channel: "web" | "mobile" = "web") {
  const userId = randomUUID();
  userIds.push(userId);
  const now = new Date("2026-07-08T09:10:11.000Z");
  await prisma.user.create({ data: { id: userId } });

  const challengeId = randomUUID();
  const code = generateLoginCode();
  const attemptToken = generateOpaqueToken();
  await prisma.loginChallenge.create({
    data: {
      id: challengeId,
      userId,
      codeDigest: digestLoginCode(challengeId, code, hmacKey),
      attemptDigest: digestOpaqueToken(attemptToken),
      createdAt: now,
      expiresAt: new Date(now.getTime() + 10 * 60_000),
    },
  });
  const session = await completeLoginAndIssueSession(
    prisma,
    challengeId,
    attemptToken,
    code,
    hmacKey,
    null,
    now,
  );
  if (session.status !== "issued") {
    throw new Error("Synthetic LOGIN did not issue an access session");
  }

  return {
    app: createRecoveryHttpApp({
      prisma,
      clock: () => new Date(now),
      channel:
        channel === "web"
          ? { kind: "web", origin: webOrigin }
          : { kind: "mobile" },
    }),
    userId,
    accessToken: session.accessToken,
  };
}

async function withServer<T>(
  app: ReturnType<typeof createRecoveryHttpApp>,
  run: (base: string) => Promise<T>,
) {
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Missing loopback address");
    }
    return await run(`http://127.0.0.1:${address.port}/api/v1/auth`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function webRequest(
  base: string,
  route: string,
  method: "GET" | "POST",
  token: string | null,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return fetch(`${base}/${route}`, {
    method,
    headers: {
      Origin: webOrigin,
      ...(token === null ? {} : { Cookie: `__Host-agenda_access=${token}` }),
      ...(method === "POST"
        ? {
            "content-type": "application/json",
            "X-Agenda-CSRF": "1",
          }
        : {}),
      ...headers,
    },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
}

function mobileRequest(
  base: string,
  route: string,
  method: "GET" | "POST",
  token: string | null,
  body?: unknown,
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
        method,
        headers: {
          ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
          ...(method === "POST" ? { "content-type": "application/json" } : {}),
          ...headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          const headers = new Headers();
          for (const [name, value] of Object.entries(response.headers)) {
            if (Array.isArray(value)) {
              for (const entry of value) headers.append(name, entry);
            } else if (value !== undefined) {
              headers.set(name, value);
            }
          }
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: response.statusCode,
            headers,
            json: async () => JSON.parse(text),
          });
        });
      },
    );
    request.on("error", reject);
    if (method === "POST") request.end(JSON.stringify(body));
    else request.end();
  });
}

function identityFixture() {
  const localPart = "recovery+" + randomUUID();
  registrationLocals.push(localPart);
  const domainAscii = "example.invalid";
  const email = localPart + "@" + domainAscii;
  const identity = { localPart, domainAscii };
  const now = new Date("2026-07-08T09:10:11.000Z");
  const clock = () => new Date(now);
  const registrationCodes: string[] = [];
  const loginCodes: string[] = [];
  const reauthCodes: string[] = [];
  let recoveryAllowed = true;
  const loginMail = async ({ code }: { code: string }) => {
    loginCodes.push(code);
    return "accepted" as const;
  };
  const registration = createRegistrationService({
    prisma,
    clock,
    hmacKey: randomBytes(32),
    parseEmail: (value) => {
      const parsed = parseRegistrationEmail(value);
      if (!parsed) throw new Error("Invalid synthetic registration email");
      return parsed;
    },
    admit: async ({ ip }) => ip === "127.0.0.1",
    provider: async ({ code }) => {
      registrationCodes.push(code);
      return "accepted";
    },
    readVerifiedRange: async () => "A".repeat(35) + ":1",
  });
  const start = createLoginStartService({
    prisma,
    clock,
    hmacKey,
    issuanceIpKey: randomBytes(32),
    provider: loginMail,
    reserveAdmission: async ({ ip }) => ip === "127.0.0.1",
  });
  const resend = createLoginResendService({
    prisma,
    clock,
    hmacKey,
    provider: loginMail,
    admit: async () => true,
  });
  const app = createIdentityHttpApp({
    channel: { kind: "web", origin: webOrigin },
    registration,
    login: {
      start: start.start,
      resend: resend.resend,
      complete: ({ challengeId, attemptToken, code, selectedSessionId }) =>
        completeLoginAndIssueSession(
          prisma,
          challengeId,
          attemptToken,
          code,
          hmacKey,
          selectedSessionId,
          clock,
        ),
    },
    recovery: {
      prisma,
      clock,
      passwordRecovery: createPasswordRecoveryService({
        prisma,
        clock,
        readVerifiedRange: async () => "A".repeat(35) + ":1",
        admit: async ({ ip }) => recoveryAllowed && ip === "127.0.0.1",
      }),
      reauth: createRecoveryReauthService({
        prisma,
        clock,
        hmacKey: randomBytes(32),
        admit: async ({ ip }) => ip === "127.0.0.1",
        provider: async ({ code }) => {
          reauthCodes.push(code);
          return "accepted";
        },
      }),
    },
    sessions: { prisma, clock },
  });
  return {
    app,
    email,
    identity,
    registrationCodes,
    loginCodes,
    reauthCodes,
    allowRecovery: (allowed: boolean) => {
      recoveryAllowed = allowed;
    },
  };
}

function cookiePair(response: Response, name: string): string {
  const cookie = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith(name + "="));
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("Secure");
  if (!cookie) throw new Error("Expected a protected session cookie");
  return cookie.split(";")[0];
}

const statusRoute = "recovery-codes/status";
const initializeRoute = "recovery-codes/initialize";

describe("recovery HTTP over synthetic PostgreSQL", () => {
  it("protects issuance and rotation over the full HTTP identity lifecycle", async () => {
    const existing = await fixture();
    const f = identityFixture();
    const password = "Synthetic lifecycle recovery 93!";
    await withServer(f.app, async (base) => {
      const registered = await webRequest(base, "register", "POST", null, {
        email: f.email,
      });
      expect(registered.status).toBe(202);
      expect(f.registrationCodes).toHaveLength(1);
      const verified = await webRequest(base, "email/verify", "POST", null, {
        email: f.email,
        password,
        code: f.registrationCodes[0],
      });
      const credential = await prisma.userCredential.findUnique({
        where: { localPart_domainAscii: f.identity },
        select: { userId: true },
      });
      if (!credential)
        throw new Error("Registration did not create an account");
      const { userId } = credential;
      userIds.push(userId);
      expect(verified.status).toBe(204);
      expect(await verified.text()).toBe("");
      expect(verified.headers.getSetCookie()).toEqual([]);
      expect(await prisma.calendar.count({ where: { ownerId: userId } })).toBe(
        1,
      );
      expect(await prisma.recoveryCode.count({ where: { userId } })).toBe(0);

      const login = await webRequest(base, "login", "POST", null, {
        email: f.email,
        password,
      });
      expect(login.status).toBe(202);
      expect(login.headers.getSetCookie()).toEqual([]);
      expect(f.loginCodes).toHaveLength(1);
      const proof = (await login.json()) as {
        challengeId: string;
        attemptToken: string;
      };
      const premature = await webRequest(
        base,
        initializeRoute,
        "POST",
        null,
        {},
        { Cookie: "__Host-agenda_access=" + proof.attemptToken },
      );
      expect(premature.status).toBe(401);
      expect(await prisma.recoveryCode.count({ where: { userId } })).toBe(0);

      const completed = await webRequest(base, "login/verify", "POST", null, {
        ...proof,
        code: f.loginCodes[0],
      });
      expect(completed.status).toBe(204);
      const access = cookiePair(completed, "__Host-agenda_access");
      const refresh = cookiePair(completed, "__Host-agenda_refresh");
      const cookies = { Cookie: access + "; " + refresh };

      const issued = await webRequest(
        base,
        initializeRoute,
        "POST",
        null,
        {},
        cookies,
      );
      expect(issued.status).toBe(201);
      expect(issued.headers.get("cache-control")).toContain("no-store");
      expect(issued.headers.get("etag")).toBeNull();
      const { codes } = (await issued.json()) as { codes: string[] };
      expect(new Set(codes).size).toBe(10);
      expect(codes).toHaveLength(10);
      const rows = await prisma.recoveryCode.findMany({
        where: { userId },
        select: { digest: true },
      });
      expect(rows.map(({ digest }) => digest).sort()).toEqual(
        codes.map(digestRecoveryCode).sort(),
      );

      const otherStatus = await webRequest(
        base,
        statusRoute,
        "GET",
        existing.accessToken,
      );
      expect(otherStatus.status).toBe(200);
      expect(await otherStatus.json()).toEqual({ initialized: false });
      const repeated = await webRequest(
        base,
        initializeRoute,
        "POST",
        null,
        {},
        cookies,
      );
      expect(repeated.status).toBe(409);
      expect(await repeated.text()).toBe("");

      const reauth = await webRequest(
        base,
        "reauth/start",
        "POST",
        null,
        {
          password,
          requestId: randomUUID(),
        },
        cookies,
      );
      expect(reauth.status).toBe(202);
      expect(f.reauthCodes).toHaveLength(1);
      const { challengeId } = (await reauth.json()) as { challengeId: string };
      const verifiedReauth = await webRequest(
        base,
        "reauth/verify",
        "POST",
        null,
        {
          challengeId,
          code: f.reauthCodes[0],
        },
        cookies,
      );
      expect(verifiedReauth.status).toBe(200);
      const { proof: regenerationProof } = (await verifiedReauth.json()) as {
        proof: string;
      };
      const regenerate = "recovery-codes/regenerate";
      const foreignProof = await webRequest(
        base,
        regenerate,
        "POST",
        existing.accessToken,
        {
          proof: regenerationProof,
        },
      );
      expect(foreignProof.status).toBe(401);
      const rotated = await webRequest(
        base,
        regenerate,
        "POST",
        null,
        {
          proof: regenerationProof,
        },
        cookies,
      );
      expect(rotated.status).toBe(200);
      expect(rotated.headers.get("cache-control")).toContain("no-store");
      const replacement = (await rotated.json()) as { codes: string[] };
      expect(replacement.codes).toHaveLength(10);
      expect(new Set(replacement.codes).size).toBe(10);
      const active = await prisma.recoveryCode.findMany({
        where: { userId, revokedAt: null },
        select: { digest: true },
      });
      expect(active.map(({ digest }) => digest).sort()).toEqual(
        replacement.codes.map(digestRecoveryCode).sort(),
      );
      expect(
        active.some(({ digest }) =>
          codes.map(digestRecoveryCode).includes(digest),
        ),
      ).toBe(false);
      const replay = await webRequest(
        base,
        regenerate,
        "POST",
        null,
        { proof: regenerationProof },
        cookies,
      );
      expect(replay.status).toBe(401);

      const secondLogin = await webRequest(base, "login", "POST", null, {
        email: f.email,
        password,
      });
      expect(secondLogin.status).toBe(202);
      const secondProof = (await secondLogin.json()) as typeof proof;
      const secondSession = await webRequest(
        base,
        "login/verify",
        "POST",
        null,
        {
          ...secondProof,
          code: f.loginCodes.at(-1),
        },
      );
      expect(secondSession.status).toBe(204);
      const otherAccess = cookiePair(secondSession, "__Host-agenda_access");
      const otherRefresh = cookiePair(secondSession, "__Host-agenda_refresh");

      const nextLogin = await webRequest(base, "login", "POST", null, {
        email: f.email,
        password,
      });
      const openChallenge = {
        ...((await nextLogin.json()) as typeof proof),
        code: f.loginCodes.at(-1),
      };
      const nextPassword = "Synthetic recovered password 269!";
      const resetRoute = "password/recover";
      const reset = {
        email: f.email,
        code: replacement.codes[0],
        password: nextPassword,
      };
      const denied = await webRequest(base, resetRoute, "POST", null, reset, {
        Origin: "https://untrusted.example.invalid",
      });
      expect(denied.status).toBe(403);
      f.allowRecovery(false);
      const rateLimited = await webRequest(
        base,
        resetRoute,
        "POST",
        null,
        reset,
      );
      expect(rateLimited.status).toBe(202);
      expect(await rateLimited.text()).toBe("");
      f.allowRecovery(true);

      const unknown = await webRequest(base, resetRoute, "POST", null, {
        ...reset,
        email: randomUUID() + "@example.invalid",
      });
      const invalid = await webRequest(base, resetRoute, "POST", null, {
        ...reset,
        code: generateOpaqueToken().slice(0, 32),
      });
      for (const candidate of [unknown, invalid]) {
        expect(candidate.status).toBe(202);
        expect(await candidate.text()).toBe("");
        expect(candidate.headers.getSetCookie()).toEqual([]);
      }
      expect(
        await prisma.authSession.count({ where: { userId, revokedAt: null } }),
      ).toBe(2);
      expect(
        await prisma.recoveryCode.count({
          where: { userId, consumedAt: { not: null } },
        }),
      ).toBe(0);

      const [resetA, resetB] = await Promise.all([
        webRequest(base, resetRoute, "POST", null, reset),
        webRequest(base, resetRoute, "POST", null, reset),
      ]);
      for (const response of [resetA, resetB]) {
        expect(response.status).toBe(202);
        expect(await response.text()).toBe("");
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect(response.headers.getSetCookie()).toEqual([]);
      }
      expect(
        await prisma.recoveryCode.count({
          where: {
            userId,
            digest: digestRecoveryCode(reset.code),
            consumedAt: { not: null },
          },
        }),
      ).toBe(1);
      expect(
        await prisma.authSession.count({ where: { userId, revokedAt: null } }),
      ).toBe(0);
      const staleChallenge = await webRequest(
        base,
        "login/verify",
        "POST",
        null,
        openChallenge,
      );
      expect(staleChallenge.status).toBe(401);
      for (const pair of [access, otherAccess]) {
        const stale = await webRequest(
          base,
          statusRoute,
          "GET",
          null,
          undefined,
          { Cookie: pair },
        );
        expect(stale.status).toBe(401);
      }
      const staleRefresh = await webRequest(
        base,
        "refresh",
        "POST",
        null,
        {},
        { Cookie: otherRefresh },
      );
      expect(staleRefresh.status).toBe(401);
      const validOther = await webRequest(
        base,
        statusRoute,
        "GET",
        existing.accessToken,
      );
      expect(validOther.status).toBe(200);

      f.loginCodes.length = 0;
      await webRequest(base, "login", "POST", null, {
        email: f.email,
        password,
      });
      expect(f.loginCodes).toHaveLength(0);
      const renewed = await webRequest(base, "login", "POST", null, {
        email: f.email,
        password: nextPassword,
      });
      expect(renewed.status).toBe(202);
      expect(renewed.headers.getSetCookie()).toEqual([]);
      expect(f.loginCodes).toHaveLength(1);
      const renewedSession = await webRequest(
        base,
        "login/verify",
        "POST",
        null,
        {
          ...((await renewed.json()) as typeof proof),
          code: f.loginCodes[0],
        },
      );
      expect(renewedSession.status).toBe(204);
      const newAccess = cookiePair(renewedSession, "__Host-agenda_access");
      const newRefresh = cookiePair(renewedSession, "__Host-agenda_refresh");
      const logout = await webRequest(
        base,
        "logout",
        "POST",
        null,
        {},
        { Cookie: newAccess + "; " + newRefresh },
      );
      expect(logout.status).toBe(204);
      const stale = await webRequest(
        base,
        statusRoute,
        "GET",
        null,
        undefined,
        { Cookie: newAccess },
      );
      expect(stale.status).toBe(401);
    });
  }, 20_000);

  it("returns only initialization status and issues one set through the web cookie boundary", async () => {
    const f = await fixture();
    await withServer(f.app, async (base) => {
      const statusBefore = await webRequest(
        base,
        statusRoute,
        "GET",
        f.accessToken,
      );
      expect(statusBefore.status).toBe(200);
      expect(await statusBefore.json()).toEqual({ initialized: false });
      expect(statusBefore.headers.get("cache-control")).toContain("no-store");
      expect(statusBefore.headers.get("etag")).toBeNull();
      expect(statusBefore.headers.get("set-cookie")).toBeNull();

      const initialized = await webRequest(
        base,
        initializeRoute,
        "POST",
        f.accessToken,
        {},
      );
      expect(initialized.status).toBe(201);
      expect(initialized.headers.get("cache-control")).toContain("no-store");
      expect(initialized.headers.get("etag")).toBeNull();
      expect(initialized.headers.get("set-cookie")).toBeNull();
      const body = (await initialized.json()) as { codes: string[] };
      expect(body.codes).toHaveLength(10);
      expect(new Set(body.codes).size).toBe(10);
      expect(body.codes.every((code) => /^[A-Za-z0-9_-]{32}$/.test(code))).toBe(
        true,
      );

      const rows = await prisma.recoveryCode.findMany({
        where: { userId: f.userId },
        select: { digest: true },
      });
      expect(rows).toHaveLength(10);
      expect(rows.map(({ digest }) => digest).sort()).toEqual(
        body.codes.map(digestRecoveryCode).sort(),
      );
      expect(rows.some(({ digest }) => body.codes.includes(digest))).toBe(
        false,
      );

      const repeated = await webRequest(
        base,
        initializeRoute,
        "POST",
        f.accessToken,
        {},
      );
      expect(repeated.status).toBe(409);
      expect(repeated.headers.get("cache-control")).toContain("no-store");
      expect(repeated.headers.get("set-cookie")).toBeNull();
      expect(await repeated.text()).toBe("");

      const statusAfter = await webRequest(
        base,
        statusRoute,
        "GET",
        f.accessToken,
      );
      expect(await statusAfter.json()).toEqual({ initialized: true });
      expect(statusAfter.headers.get("set-cookie")).toBeNull();
    });
  });

  it("returns 401 for invalid access proof and leaves no recovery rows or cookies", async () => {
    const f = await fixture();
    const invalidToken = generateOpaqueToken();
    await withServer(f.app, async (base) => {
      const invalidRequests = [
        webRequest(base, statusRoute, "GET", invalidToken),
        webRequest(base, statusRoute, "GET", null),
        webRequest(base, statusRoute, "GET", null, undefined, {
          Cookie: "__Host-agenda_access",
        }),
        webRequest(base, statusRoute, "GET", null, undefined, {
          Cookie: "theme=synthetic",
        }),
        webRequest(base, statusRoute, "GET", null, undefined, {
          Cookie: `__Host-agenda_access=${invalidToken}; __Host-agenda_access=${invalidToken}`,
        }),
        webRequest(base, statusRoute, "GET", f.accessToken, undefined, {
          Authorization: `Bearer ${f.accessToken}`,
        }),
      ];
      for (const responsePromise of invalidRequests) {
        const response = await responsePromise;
        expect(response.status).toBe(401);
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect(response.headers.get("etag")).toBeNull();
        expect(response.headers.get("set-cookie")).toBeNull();
        expect(await response.text()).toBe("");
      }

      const initialize = await webRequest(
        base,
        initializeRoute,
        "POST",
        invalidToken,
        {},
      );
      expect(initialize.status).toBe(401);
      expect(initialize.headers.get("cache-control")).toContain("no-store");
      expect(initialize.headers.get("set-cookie")).toBeNull();
      expect(await initialize.text()).toBe("");
      expect(
        await prisma.recoveryCode.count({ where: { userId: f.userId } }),
      ).toBe(0);

      const invalidBody = await webRequest(
        base,
        initializeRoute,
        "POST",
        f.accessToken,
        { unexpected: true },
      );
      expect(invalidBody.status).toBe(400);
      expect(invalidBody.headers.get("cache-control")).toContain("no-store");
      expect(invalidBody.headers.get("set-cookie")).toBeNull();
      expect(
        await prisma.recoveryCode.count({ where: { userId: f.userId } }),
      ).toBe(0);
    });
  });

  it("allows only one concurrent initialization to return codes", async () => {
    const f = await fixture();
    await withServer(f.app, async (base) => {
      const outcomes = await Promise.all([
        webRequest(base, initializeRoute, "POST", f.accessToken, {}),
        webRequest(base, initializeRoute, "POST", f.accessToken, {}),
      ]);
      expect(outcomes.map(({ status }) => status).sort()).toEqual([201, 409]);
      const issued = outcomes.find(({ status }) => status === 201);
      const rejected = outcomes.find(({ status }) => status === 409);
      expect(issued).toBeDefined();
      expect(rejected).toBeDefined();
      expect(
        ((await issued!.json()) as { codes: string[] }).codes,
      ).toHaveLength(10);
      expect(await rejected!.text()).toBe("");
      expect(
        outcomes.every(
          (response) => response.headers.get("set-cookie") === null,
        ),
      ).toBe(true);
      expect(
        await prisma.recoveryCode.count({ where: { userId: f.userId } }),
      ).toBe(10);
    });
  });

  it("uses a bearer token for mobile without browser or cookie signals", async () => {
    const f = await fixture("mobile");
    await withServer(f.app, async (base) => {
      const status = await mobileRequest(
        base,
        statusRoute,
        "GET",
        f.accessToken,
      );
      expect(status.status).toBe(200);
      expect(await status.json()).toEqual({ initialized: false });
      expect(status.headers.get("cache-control")).toContain("no-store");
      expect(status.headers.get("set-cookie")).toBeNull();

      for (const browserSignal of [
        { Origin: webOrigin },
        { Cookie: "synthetic=browser" },
        { "Sec-Fetch-Site": "same-origin" },
      ]) {
        expect(
          (
            await mobileRequest(
              base,
              statusRoute,
              "GET",
              f.accessToken,
              undefined,
              browserSignal,
            )
          ).status,
        ).toBe(403);
      }
      expect((await mobileRequest(base, statusRoute, "GET", null)).status).toBe(
        401,
      );
      expect(
        (await mobileRequest(base, statusRoute, "GET", "malformed")).status,
      ).toBe(401);

      const initialized = await mobileRequest(
        base,
        initializeRoute,
        "POST",
        f.accessToken,
        {},
      );
      expect(initialized.status).toBe(201);
      expect(initialized.headers.get("cache-control")).toContain("no-store");
      expect(initialized.headers.get("set-cookie")).toBeNull();
      expect(
        ((await initialized.json()) as { codes: string[] }).codes,
      ).toHaveLength(10);
    });
  });
});
