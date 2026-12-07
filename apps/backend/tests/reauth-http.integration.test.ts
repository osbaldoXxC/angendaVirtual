import { randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ACCESS_COOKIE_NAME } from "../src/auth-http-boundary.js";
import { createAuthHttpApp } from "../src/auth-http.js";
import { createReauthHttpApp } from "../src/reauth-http.js";
import { createRecoveryReauthService } from "../src/recovery-reauth.js";
import { hashPasswordBytes } from "../src/password-hash.js";
import { replaceRecoveryCodeSet } from "../src/recovery-code-store.js";
import { digestRecoveryCode } from "../src/recovery-codes.js";
import {
  issueAuthenticatedSession,
  revokeOwnedSession,
} from "../src/session-tokens.js";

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
const sessionIds: string[] = [];
const auxiliaryKeys: Buffer[] = [];
const password = "Synthetic recovery HTTP password 75!";
const webOrigin = "https://agenda.example.invalid";

afterAll(async () => {
  await prisma.recoveryRegenerationResendEvent.deleteMany({
    where: { challenge: { session: { userId: { in: userIds } } } },
  });
  await prisma.recoveryRegenerationChallenge.deleteMany({
    where: { sessionId: { in: sessionIds } },
  });
  await prisma.recoveryCode.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.refreshToken.deleteMany({
    where: { sessionId: { in: sessionIds } },
  });
  await prisma.authSession.deleteMany({ where: { id: { in: sessionIds } } });
  await prisma.userCredential.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
  hmacKey.fill(0);
  for (const key of auxiliaryKeys) key.fill(0);
});

async function fixture(channel: "web" | "mobile", sessionCount = 1) {
  const userId = randomUUID();
  userIds.push(userId);
  const now = new Date("2026-05-06T07:08:09.000Z");
  const identity = {
    localPart: `reauth-http+${randomUUID()}`,
    domainAscii: "example.invalid",
  };
  const passwordHash = await hashPasswordBytes(Buffer.from(password));
  await prisma.user.create({
    data: { id: userId, recoveryInitialIssuedAt: now },
  });
  await prisma.userCredential.create({
    data: {
      userId,
      ...identity,
      passwordHash,
      verifiedAt: new Date(now.getTime() - 86_400_000),
    },
  });
  const oldCodes = await prisma.$transaction((tx) =>
    replaceRecoveryCodeSet(tx, userId, new Date(now.getTime() - 1_000)),
  );
  if (!oldCodes) throw new Error("Synthetic prior recovery set was not issued");

  const sessions: Array<{ sessionId: string; accessToken: string }> = [];
  for (let index = 0; index < sessionCount; index += 1) {
    const session = await prisma.$transaction((tx) =>
      issueAuthenticatedSession(tx, userId, null, now),
    );
    if (session.status !== "issued")
      throw new Error("Synthetic LOGIN session was not issued");
    sessions.push({
      sessionId: session.sessionId,
      accessToken: session.accessToken,
    });
    sessionIds.push(session.sessionId);
  }

  const mails: Array<{ code: string }> = [];
  const provider = vi.fn(async (mail: (typeof mails)[number]) => {
    mails.push(mail);
    return "accepted" as const;
  });
  const admit = vi.fn(async () => true);
  const service = createRecoveryReauthService({
    prisma,
    hmacKey,
    clock: () => now,
    provider,
    admit,
  });
  const app = createReauthHttpApp({
    service,
    channel:
      channel === "web"
        ? { kind: "web", origin: webOrigin }
        : { kind: "mobile" },
  });
  return {
    userId,
    now,
    oldCodes,
    sessions,
    mails,
    provider,
    admit,
    app,
  };
}

function createComposedApp(f: Awaited<ReturnType<typeof fixture>>) {
  const loginHmacKey = randomBytes(32);
  const issuanceIpKey = randomBytes(32);
  const registrationHmacKey = randomBytes(32);
  auxiliaryKeys.push(loginHmacKey, issuanceIpKey, registrationHmacKey);
  return createAuthHttpApp({
    prisma,
    clock: () => new Date(f.now),
    channel: { kind: "web", origin: webOrigin },
    registration: {
      provider: async () => "accepted",
      readVerifiedRange: async () => `${"A".repeat(35)}:1`,
      hmacKey: registrationHmacKey,
    },
    loginStart: {
      reserveAdmission: async () => true,
      provider: async () => "accepted",
      hmacKey: loginHmacKey,
      issuanceIpKey,
    },
    loginResend: { admit: async () => true },
    recoveryReauth: { provider: f.provider, admit: f.admit, hmacKey },
  });
}

async function withServer<T>(
  app: ReturnType<typeof createReauthHttpApp>,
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

const post = (
  base: string,
  route: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  fetch(`${base}/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

function webHeaders(accessToken: string, csrf = "1") {
  return {
    Origin: webOrigin,
    "X-Agenda-CSRF": csrf,
    Cookie: `${ACCESS_COOKIE_NAME}=${accessToken}`,
  };
}

function mobilePost(
  base: string,
  route: string,
  body: unknown,
  headers: Record<string, string>,
) {
  const target = new URL(`${base}/${route}`);
  return new Promise<{
    status: number | undefined;
    headers: Headers;
    text: string;
    json: () => Promise<unknown>;
  }>((resolve, reject) => {
    const request = httpRequest(
      target,
      {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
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
            text,
            json: async () => JSON.parse(text),
          });
        });
      },
    );
    request.on("error", reject);
    request.end(JSON.stringify(body));
  });
}

describe("recovery reauthentication HTTP (synthetic PostgreSQL)", () => {
  it("rejects bad web CSRF and malformed payloads before domain access", async () => {
    const f = await fixture("web");
    const sessionLookup = vi.spyOn(prisma.authSession, "findMany");
    try {
      await withServer(f.app, async (base) => {
        const csrf = await post(
          base,
          "reauth/start",
          { password },
          webHeaders(f.sessions[0]!.accessToken, "incorrect"),
        );
        expect(csrf.status).toBe(403);
        expect(await csrf.text()).toBe("");
        expect(csrf.headers.get("cache-control")).toContain("no-store");

        const malformed = await post(
          base,
          "reauth/start",
          { password, extra: true },
          webHeaders(f.sessions[0]!.accessToken),
        );
        expect(malformed.status).toBe(400);
        expect(await malformed.text()).toBe("");

        const unauthorized = await post(
          base,
          "reauth/start",
          { password },
          {
            Origin: webOrigin,
            "X-Agenda-CSRF": "1",
          },
        );
        expect(unauthorized.status).toBe(401);
        expect(await unauthorized.text()).toBe("");
      });

      expect(sessionLookup).not.toHaveBeenCalled();
      expect(f.admit).not.toHaveBeenCalled();
      expect(f.provider).not.toHaveBeenCalled();
      expect(
        await prisma.recoveryRegenerationChallenge.count({
          where: { sessionId: f.sessions[0]!.sessionId },
        }),
      ).toBe(0);
    } finally {
      sessionLookup.mockRestore();
    }
  });

  it("uses only the web access cookie and returns one-use proof and codes without cookies", async () => {
    const f = await fixture("web", 2);
    await withServer(createComposedApp(f), async (base) => {
      const bearerOnly = await post(
        base,
        "reauth/start",
        { password },
        {
          Origin: webOrigin,
          "X-Agenda-CSRF": "1",
          Authorization: `Bearer ${f.sessions[0]!.accessToken}`,
        },
      );
      expect(bearerOnly.status).toBe(401);
      expect(await bearerOnly.text()).toBe("");

      const deniedStart = await post(
        base,
        "reauth/start",
        { password: "Synthetic invalid recovery HTTP password 76!" },
        webHeaders(f.sessions[0]!.accessToken),
      );
      expect(deniedStart.status).toBe(401);
      expect(await deniedStart.text()).toBe("");
      expect(deniedStart.headers.get("cache-control")).toContain("no-store");

      const started = await post(
        base,
        "reauth/start",
        { password },
        webHeaders(f.sessions[0]!.accessToken),
      );
      expect(started.status).toBe(202);
      expect(started.headers.get("cache-control")).toContain("no-store");
      expect(started.headers.get("etag")).toBeNull();
      expect(started.headers.get("set-cookie")).toBeNull();
      const startBody = (await started.json()) as { challengeId: string };
      expect(Object.keys(startBody)).toEqual(["challengeId"]);

      f.now.setTime(f.now.getTime() + 120_000);
      const resend = await post(
        base,
        "reauth/start",
        { challengeId: startBody.challengeId, requestId: randomUUID() },
        webHeaders(f.sessions[0]!.accessToken),
      );
      expect(resend.status).toBe(202);
      expect(await resend.text()).toBe("");
      expect(resend.headers.get("cache-control")).toContain("no-store");
      expect(resend.headers.get("set-cookie")).toBeNull();
      expect(f.provider).toHaveBeenCalledTimes(2);

      const deliveredCode = f.mails[1]!.code;
      const incorrectCode =
        deliveredCode === "ZZZZZZZZ" ? "YYYYYYYY" : "ZZZZZZZZ";
      const invalidOtp = await post(
        base,
        "reauth/verify",
        { challengeId: startBody.challengeId, code: incorrectCode },
        webHeaders(f.sessions[0]!.accessToken),
      );
      expect(invalidOtp.status).toBe(401);
      expect(await invalidOtp.text()).toBe("");
      expect(invalidOtp.headers.get("set-cookie")).toBeNull();

      const verified = await post(
        base,
        "reauth/verify",
        { challengeId: startBody.challengeId, code: deliveredCode },
        webHeaders(f.sessions[0]!.accessToken),
      );
      expect(verified.status).toBe(200);
      expect(verified.headers.get("cache-control")).toContain("no-store");
      expect(verified.headers.get("set-cookie")).toBeNull();
      const verifyBody = (await verified.json()) as { proof: string };
      expect(Object.keys(verifyBody)).toEqual(["proof"]);

      const crossSession = await post(
        base,
        "recovery-codes/regenerate",
        { proof: verifyBody.proof },
        webHeaders(f.sessions[1]!.accessToken),
      );
      expect(crossSession.status).toBe(401);
      expect(await crossSession.text()).toBe("");
      expect(
        await prisma.recoveryCode.count({
          where: { userId: f.userId, revokedAt: null },
        }),
      ).toBe(10);

      const regenerated = await post(
        base,
        "recovery-codes/regenerate",
        { proof: verifyBody.proof },
        webHeaders(f.sessions[0]!.accessToken),
      );
      expect(regenerated.status).toBe(201);
      expect(regenerated.headers.get("cache-control")).toContain("no-store");
      expect(regenerated.headers.get("etag")).toBeNull();
      expect(regenerated.headers.get("set-cookie")).toBeNull();
      const codes = ((await regenerated.json()) as { codes: string[] }).codes;
      expect(codes).toHaveLength(10);
      expect(new Set(codes).size).toBe(10);

      const oldDigests = f.oldCodes.map(digestRecoveryCode);
      const newDigests = codes.map(digestRecoveryCode);
      const rows = await prisma.recoveryCode.findMany({
        where: { userId: f.userId },
      });
      expect(rows).toHaveLength(20);
      expect(
        rows
          .filter(({ digest }) => oldDigests.includes(digest))
          .every(({ revokedAt }) => revokedAt !== null),
      ).toBe(true);
      const activeRows = rows.filter(({ revokedAt }) => revokedAt === null);
      expect(activeRows).toHaveLength(10);
      expect(activeRows.map(({ digest }) => digest).sort()).toEqual(
        newDigests.sort(),
      );
      expect(rows.some(({ digest }) => codes.includes(digest))).toBe(false);

      const replay = await post(
        base,
        "recovery-codes/regenerate",
        { proof: verifyBody.proof },
        webHeaders(f.sessions[0]!.accessToken),
      );
      expect(replay.status).toBe(401);
      expect(await replay.text()).toBe("");

      const secondStarted = await post(
        base,
        "reauth/start",
        { password },
        webHeaders(f.sessions[1]!.accessToken),
      );
      expect(secondStarted.status).toBe(202);
      const secondChallenge = (await secondStarted.json()) as {
        challengeId: string;
      };
      const secondProofResponse = await post(
        base,
        "reauth/verify",
        {
          challengeId: secondChallenge.challengeId,
          code: f.mails[2]!.code,
        },
        webHeaders(f.sessions[1]!.accessToken),
      );
      expect(secondProofResponse.status).toBe(200);
      const secondProof = (await secondProofResponse.json()) as {
        proof: string;
      };
      await prisma.$transaction((tx) =>
        revokeOwnedSession(tx, f.userId, f.sessions[1]!.sessionId, f.now),
      );
      const revokedSession = await post(
        base,
        "recovery-codes/regenerate",
        { proof: secondProof.proof },
        webHeaders(f.sessions[1]!.accessToken),
      );
      expect(revokedSession.status).toBe(401);
      expect(await revokedSession.text()).toBe("");
      expect(
        await prisma.recoveryCode.count({
          where: { userId: f.userId, revokedAt: null },
        }),
      ).toBe(10);
    });
  });

  it("accepts mobile Bearer without Origin or Cookie and disables caching", async () => {
    const f = await fixture("mobile");
    await withServer(f.app, async (base) => {
      const bearer = { Authorization: `Bearer ${f.sessions[0]!.accessToken}` };
      const started = await mobilePost(
        base,
        "reauth/start",
        { password },
        bearer,
      );
      expect(started.status).toBe(202);
      expect(started.headers.get("cache-control")).toContain("no-store");
      expect(started.headers.get("etag")).toBeNull();
      expect(started.headers.get("set-cookie")).toBeNull();
      const challenge = (await started.json()) as { challengeId: string };

      const verified = await mobilePost(
        base,
        "reauth/verify",
        { challengeId: challenge.challengeId, code: f.mails[0]!.code },
        bearer,
      );
      expect(verified.status).toBe(200);
      expect(verified.headers.get("cache-control")).toContain("no-store");
      expect(verified.headers.get("set-cookie")).toBeNull();
      const proof = ((await verified.json()) as { proof: string }).proof;

      const regenerated = await mobilePost(
        base,
        "recovery-codes/regenerate",
        { proof },
        bearer,
      );
      expect(regenerated.status).toBe(201);
      expect(regenerated.headers.get("cache-control")).toContain("no-store");
      expect(regenerated.headers.get("set-cookie")).toBeNull();
      const codes = ((await regenerated.json()) as { codes: string[] }).codes;
      expect(codes).toHaveLength(10);

      const cookieRejected = await mobilePost(
        base,
        "reauth/start",
        { password },
        {
          ...bearer,
          Cookie: `${ACCESS_COOKIE_NAME}=${f.sessions[0]!.accessToken}`,
        },
      );
      expect(cookieRejected.status).toBe(403);
      expect(cookieRejected.text).toBe("");
      const originRejected = await mobilePost(
        base,
        "reauth/start",
        { password },
        { ...bearer, Origin: webOrigin },
      );
      expect(originRejected.status).toBe(403);
      expect(originRejected.text).toBe("");
      expect(f.admit).toHaveBeenCalledTimes(1);
    });
  });
});
