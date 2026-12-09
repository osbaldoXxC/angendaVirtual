import { randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { completeLoginAndIssueSession as completeLogin } from "../src/complete-login.js";
import { digestLoginCode, generateLoginCode } from "../src/login-code.js";
import { createRecoveryHttpApp } from "../src/recovery-http.js";
import { createSessionHttpApp } from "../src/session-http.js";
import { digestRecoveryCode } from "../src/recovery-codes.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";

import { createIntegratedJournalFixture } from "./fixtures/integrated-journal.js";

const { prisma, journal, setup, teardown } = createIntegratedJournalFixture();
const hmacKey = randomBytes(32);
const completeLoginAndIssueSession = (
  ...args: Parameters<typeof completeLogin>
) =>
  completeLogin(
    ...(args.slice(0, 7) as Parameters<typeof completeLogin>),
    journal(),
  );
beforeAll(setup);
const webOrigin = "https://agenda.example.invalid";

afterAll(async () => {
  hmacKey.fill(0);
  await teardown();
});

async function fixture(channel: "web" | "mobile" = "web") {
  const userId = randomUUID();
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
      journal: journal(),
      clock: () => new Date(now),
      channel:
        channel === "web"
          ? { kind: "web", origin: webOrigin }
          : { kind: "mobile" },
    }),
    userId,
    clock: () => new Date(now),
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

const statusRoute = "recovery-codes/status";
const initializeRoute = "recovery-codes/initialize";

describe("recovery HTTP over synthetic PostgreSQL", () => {
  it("uses the journal supplied through recovery in the composed session app", async () => {
    const f = await fixture();
    const unusedLogin = async () => {
      throw new Error("Unexpected login route");
    };
    const dependencies = {
      channel: { kind: "web", origin: webOrigin } as const,
      login: { start: unusedLogin, resend: unusedLogin, complete: unusedLogin },
      recovery: { prisma, clock: f.clock },
      lifecycle: {
        prisma,
        clock: f.clock,
        csrfKey: hmacKey,
        isWriteProtected: async () => true,
      },
    };
    await withServer(createSessionHttpApp(dependencies), async (base) => {
      const response = await webRequest(
        base,
        initializeRoute,
        "POST",
        f.accessToken,
        {},
      );
      expect(response.status).toBe(503);
    });
    expect(
      await prisma.recoveryCode.count({ where: { userId: f.userId } }),
    ).toBe(0);

    const authority = journal();
    const composed = createSessionHttpApp({
      ...dependencies,
      recovery: { ...dependencies.recovery, journal: authority },
    });
    await withServer(composed, async (base) => {
      const response = await webRequest(
        base,
        initializeRoute,
        "POST",
        f.accessToken,
        {},
      );
      expect(response.status).toBe(201);
    });
    expect(
      await prisma.recoveryCode.count({ where: { userId: f.userId } }),
    ).toBe(10);

    expect(() =>
      createSessionHttpApp({
        ...dependencies,
        recovery: { ...dependencies.recovery, journal: authority },
        journal: authority,
      }),
    ).not.toThrow();
    expect(() =>
      createSessionHttpApp({
        ...dependencies,
        recovery: { ...dependencies.recovery, journal: authority },
        journal: {
          ...authority,
          directory: authority.directory + "-different",
        },
      }),
    ).toThrow("Session HTTP requires a single journal authority");
    expect(() =>
      createSessionHttpApp({
        ...dependencies,
        recovery: { ...dependencies.recovery, journal: authority },
        lifecycle: {
          ...dependencies.lifecycle,
          journal: {
            ...authority,
            directory: authority.directory + "-different",
          },
        },
      }),
    ).toThrow("Session HTTP requires a single journal authority");
  });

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
