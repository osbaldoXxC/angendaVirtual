import { randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { createAuthHttpApp } from "../src/auth-http-boundary.js";
import { createSessionLifecycleRouter } from "../src/session-lifecycle-http.js";
import { createSessionHttpApp } from "../src/session-http.js";
import {
  authenticateAccessToken,
  issueAuthenticatedSession,
} from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Isolated local agenda_test database required");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const userIds: string[] = [];
const webOrigin = "https://agenda.example.invalid";
const key = randomBytes(32);

afterAll(async () => {
  await prisma.refreshToken.deleteMany({
    where: { session: { userId: { in: userIds } } },
  });
  await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
  key.fill(0);
});

async function issue(now: Date) {
  const userId = randomUUID();
  userIds.push(userId);
  await prisma.user.create({ data: { id: userId } });
  const session = await prisma.$transaction((tx) =>
    issueAuthenticatedSession(tx, userId, null, now),
  );
  if (session.status !== "issued")
    throw new Error("Synthetic session not issued");
  return session;
}

async function withServer(
  channel: { kind: "web"; origin: string } | { kind: "mobile" },
  clock: () => Date,
  gate: () => Promise<boolean>,
  run: (base: string) => Promise<void>,
) {
  const app = createAuthHttpApp(
    createSessionLifecycleRouter({
      prisma,
      clock,
      channel,
      csrfKey: key,
      isWriteProtected: gate,
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing loopback address");
    await run(`http://127.0.0.1:${address.port}/api/v1/auth`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function webRequest(
  base: string,
  route: string,
  refresh: string,
  csrf?: string,
) {
  return fetch(`${base}/${route}`, {
    method: route === "csrf" ? "GET" : "POST",
    headers: {
      Origin: webOrigin,
      Cookie: `__Host-agenda_refresh=${refresh}`,
      ...(route === "csrf" ? {} : { "Content-Type": "application/json" }),
      ...(csrf ? { "X-Agenda-CSRF": csrf } : {}),
    },
    ...(route === "csrf" ? {} : { body: "{}" }),
  });
}

function mobileRequest(
  base: string,
  route: string,
  refresh: string,
  extra: Record<string, string> = {},
) {
  return new Promise<{
    status: number;
    body: string;
    cookie: string | undefined;
  }>((resolve, reject) => {
    const request = httpRequest(
      `${base}/${route}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${refresh}`,
          ...extra,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode!,
            body: Buffer.concat(chunks).toString("utf8"),
            cookie: response.headers["set-cookie"]?.[0],
          }),
        );
      },
    );
    request.on("error", reject);
    request.end("{}");
  });
}

describe("session lifecycle HTTP (synthetic data)", () => {
  it("binds web CSRF to the session and revokes a replayed refresh family", async () => {
    const now = new Date();
    const first = await issue(now);
    const second = await issue(now);
    await withServer(
      { kind: "web", origin: webOrigin },
      () => now,
      async () => true,
      async (base) => {
        const csrfResponse = await webRequest(base, "csrf", first.refreshToken);
        expect(csrfResponse.status).toBe(200);
        expect(csrfResponse.headers.get("cache-control")).toContain("no-store");
        const { csrfToken } = await csrfResponse.json();
        const other = await webRequest(base, "csrf", second.refreshToken);
        const otherCsrf = (await other.json()).csrfToken;
        expect(
          (await webRequest(base, "refresh", first.refreshToken)).status,
        ).toBe(403);
        expect(
          (await webRequest(base, "refresh", first.refreshToken, otherCsrf))
            .status,
        ).toBe(403);
        const rotated = await webRequest(
          base,
          "refresh",
          first.refreshToken,
          csrfToken,
        );
        expect(rotated.status).toBe(204);
        const cookies = rotated.headers.getSetCookie();
        expect(cookies).toHaveLength(2);
        for (const cookie of cookies) {
          expect(cookie).toContain("HttpOnly");
          expect(cookie).toContain("Secure");
          expect(cookie).toContain("SameSite=Strict");
          expect(cookie).not.toContain("Domain=");
        }
        expect(
          (await webRequest(base, "csrf", first.refreshToken)).status,
        ).toBe(401);
        expect(
          (await webRequest(base, "refresh", first.refreshToken, csrfToken))
            .status,
        ).toBe(401);
        expect(
          (
            await prisma.authSession.findUniqueOrThrow({
              where: { id: first.sessionId },
            })
          ).revokedAt,
        ).not.toBeNull();
        expect(
          (
            await prisma.authSession.findUniqueOrThrow({
              where: { id: second.sessionId },
            })
          ).revokedAt,
        ).toBeNull();
      },
    );
  });

  it("rolls back rotation when protection is lost, but allows security logout", async () => {
    const now = new Date();
    const session = await issue(now);
    let calls = 0;
    await withServer(
      { kind: "web", origin: webOrigin },
      () => now,
      async () => ++calls === 1,
      async (base) => {
        const csrf = (
          await (await webRequest(base, "csrf", session.refreshToken)).json()
        ).csrfToken;
        expect(
          (await webRequest(base, "refresh", session.refreshToken, csrf))
            .status,
        ).toBe(503);
        expect(
          await prisma.refreshToken.count({
            where: { sessionId: session.sessionId, consumedAt: null },
          }),
        ).toBe(1);
        expect(
          await prisma.$transaction((tx) =>
            authenticateAccessToken(tx, session.accessToken, now),
          ),
        ).not.toBeNull();
        const logout = await webRequest(
          base,
          "logout",
          session.refreshToken,
          csrf,
        );
        expect(logout.status).toBe(204);
        expect(logout.headers.getSetCookie()).toHaveLength(2);
        expect(
          await prisma.$transaction((tx) =>
            authenticateAccessToken(tx, session.accessToken, now),
          ),
        ).toBeNull();
      },
    );
  });

  it("supports mobile refresh and logout using only the refresh credential", async () => {
    const now = new Date();
    const session = await issue(now);
    await withServer(
      { kind: "mobile" },
      () => now,
      async () => true,
      async (base) => {
        expect(
          (
            await mobileRequest(base, "refresh", session.refreshToken, {
              Origin: webOrigin,
            })
          ).status,
        ).toBe(403);
        const result = await mobileRequest(
          base,
          "refresh",
          session.refreshToken,
        );
        expect(result.status).toBe(200);
        expect(result.cookie).toBeUndefined();
        const tokens = JSON.parse(result.body);
        expect(Object.keys(tokens).sort()).toEqual([
          "accessToken",
          "refreshToken",
        ]);
        expect(
          (await mobileRequest(base, "logout", tokens.refreshToken)).status,
        ).toBe(204);
        expect(
          await prisma.$transaction((tx) =>
            authenticateAccessToken(tx, tokens.accessToken, now),
          ),
        ).toBeNull();
      },
    );
  });

  it("revokes the family on concurrent refresh token reuse", async () => {
    const now = new Date();
    const session = await issue(now);
    await withServer(
      { kind: "mobile" },
      () => now,
      async () => true,
      async (base) => {
        const responses = await Promise.all([
          mobileRequest(base, "refresh", session.refreshToken),
          mobileRequest(base, "refresh", session.refreshToken),
        ]);
        expect(responses.map(({ status }) => status).sort()).toEqual([
          200, 401,
        ]);
        const issued = JSON.parse(
          responses.find(({ status }) => status === 200)!.body,
        );
        expect(
          await prisma.$transaction((tx) =>
            authenticateAccessToken(tx, issued.accessToken, now),
          ),
        ).toBeNull();
      },
    );
  });

  it("revokes a replayed token even when write protection is unavailable", async () => {
    const now = new Date();
    const session = await issue(now);
    let protectedWrites = true;
    await withServer(
      { kind: "mobile" },
      () => now,
      async () => protectedWrites,
      async (base) => {
        const rotated = await mobileRequest(
          base,
          "refresh",
          session.refreshToken,
        );
        expect(rotated.status).toBe(200);
        const tokens = JSON.parse(rotated.body);
        protectedWrites = false;
        expect(
          (await mobileRequest(base, "refresh", tokens.refreshToken)).status,
        ).toBe(503);
        expect(
          (await mobileRequest(base, "refresh", session.refreshToken)).status,
        ).toBe(401);
        expect(
          await prisma.$transaction((tx) =>
            authenticateAccessToken(tx, tokens.accessToken, now),
          ),
        ).toBeNull();
      },
    );
  });

  it("mounts the lifecycle routes through the composed session application", async () => {
    const now = new Date();
    const session = await issue(now);
    const app = createSessionHttpApp({
      channel: { kind: "web", origin: webOrigin },
      login: {
        start: async () => null,
        resend: async () => {},
        complete: async () => ({ status: "denied" }),
      },
      recovery: { prisma, clock: () => now },
      lifecycle: {
        prisma,
        clock: () => now,
        csrfKey: key,
        isWriteProtected: async () => true,
      },
    });
    const server = app.listen(0, "127.0.0.1");
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
      });
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Missing loopback address");
      const base = `http://127.0.0.1:${address.port}/api/v1/auth`;
      expect(
        (await webRequest(base, "csrf", session.refreshToken)).status,
      ).toBe(200);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it("lets a web session close after its access token has expired", async () => {
    const now = new Date();
    const session = await issue(now);
    const later = new Date(now.getTime() + 20 * 60_000);
    await withServer(
      { kind: "web", origin: webOrigin },
      () => later,
      async () => false,
      async (base) => {
        expect(
          await prisma.$transaction((tx) =>
            authenticateAccessToken(tx, session.accessToken, later),
          ),
        ).toBeNull();
        const csrf = (
          await (await webRequest(base, "csrf", session.refreshToken)).json()
        ).csrfToken;
        expect(
          (await webRequest(base, "logout", session.refreshToken, csrf)).status,
        ).toBe(204);
        expect(
          (
            await prisma.authSession.findUniqueOrThrow({
              where: { id: session.sessionId },
            })
          ).revokedAt,
        ).toEqual(later);
      },
    );
  });
});
