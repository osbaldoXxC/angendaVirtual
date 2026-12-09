import { createIntegratedJournalFixture } from "./fixtures/integrated-journal.js";
import { withExperimentalJournalGuard } from "../src/durable-experimental-closure.js";
import { randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthHttpApp } from "../src/auth-http-boundary.js";
import { createSessionLifecycleRouter } from "../src/session-lifecycle-http.js";
import { createSessionHttpApp } from "../src/session-http.js";
import { reconcileSessionContainment } from "../src/session-containment.js";
import { rotateSessionTokens } from "../src/session-refresh.js";
import {
  authenticateAccessToken,
  issueAuthenticatedSession,
} from "../src/session-tokens.js";

const { prisma, journal, setup, teardown } = createIntegratedJournalFixture();
beforeAll(setup);

async function guarded<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  let failure: unknown;
  const result = await withExperimentalJournalGuard({
    ...journal(),
    work: async (tx) => {
      try {
        return await work(tx);
      } catch (error) {
        failure = error;
        throw error;
      }
    },
  });
  if (failure !== undefined) throw failure;
  if (result.status !== "ok") throw new Error("Journal unavailable in fixture");
  return result.value;
}
const userIds: string[] = [];
const webOrigin = "https://agenda.example.invalid";
const key = randomBytes(32);

afterAll(async () => {
  await prisma.refreshToken.deleteMany({
    where: { session: { userId: { in: userIds } } },
  });
  await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await teardown();
  key.fill(0);
});

async function issue(now: Date) {
  const userId = randomUUID();
  userIds.push(userId);
  await prisma.user.create({ data: { id: userId } });
  const session = await guarded((tx) =>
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
      journal: journal(),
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

async function withManagementServer(
  channel: { kind: "web"; origin: string } | { kind: "mobile" },
  clock: () => Date,
  run: (base: string) => Promise<void>,
) {
  const app = createSessionHttpApp({
    channel,
    login: {
      start: async () => null,
      resend: async () => {},
      complete: async () => ({ status: "denied" }),
    },
    recovery: { prisma, clock },
    lifecycle: {
      prisma,
      clock,
      csrfKey: key,
      isWriteProtected: async () => false,
      journal: journal(),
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

function mobileSessionRequest(
  base: string,
  path: string,
  token: string,
  method: "GET" | "DELETE",
  extra: Record<string, string> = {},
) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const request = httpRequest(
      `${base}/${path}`,
      {
        method,
        headers: { Authorization: `Bearer ${token}`, ...extra },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode!,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    request.on("error", reject);
    request.end();
  });
}

describe("session lifecycle HTTP (synthetic data)", () => {
  it("keeps logout contained when auditing fails and reconciles idempotently", async () => {
    const now = new Date();
    const session = await issue(now);
    await prisma.$executeRawUnsafe(
      `ALTER TABLE session_security_audit ADD CONSTRAINT synthetic_reject_logout CHECK (session_id <> '${session.sessionId}'::uuid OR action <> 'LOGOUT') NOT VALID`,
    );
    try {
      await withServer(
        { kind: "mobile" },
        () => now,
        async () => true,
        async (base) => {
          expect(
            (await mobileRequest(base, "logout", session.refreshToken)).status,
          ).toBe(503);
          expect(
            (await mobileRequest(base, "refresh", session.refreshToken)).status,
          ).toBe(401);
        },
      );
      await withServer(
        { kind: "web", origin: webOrigin },
        () => now,
        async () => true,
        async (base) => {
          expect(
            (await webRequest(base, "csrf", session.refreshToken)).status,
          ).toBe(401);
        },
      );
      expect(
        await guarded((tx) =>
          authenticateAccessToken(tx, session.accessToken, now),
        ),
      ).toBeNull();
      expect(
        await rotateSessionTokens(
          prisma,
          session.refreshToken,
          now,
          journal(),
          async () => true,
        ),
      ).toBeNull();
      await expect(
        reconcileSessionContainment(prisma, session.sessionId),
      ).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE session_security_audit DROP CONSTRAINT synthetic_reject_logout`,
      );
    }
    await reconcileSessionContainment(prisma, session.sessionId);
    await reconcileSessionContainment(prisma, session.sessionId);
    const events = await prisma.$queryRaw<
      Array<{ count: number }>
    >`SELECT count(*)::int AS count FROM session_security_audit WHERE session_id = ${session.sessionId}::uuid AND action = 'LOGOUT'`;
    expect(events[0]?.count).toBe(1);
    expect(
      await guarded((tx) =>
        authenticateAccessToken(tx, session.accessToken, now),
      ),
    ).toBeNull();
  });

  it("lists own sessions and fails closed without a closure authority", async () => {
    const now = new Date();
    const first = await issue(now);
    const owner = await prisma.authSession.findUniqueOrThrow({
      where: { id: first.sessionId },
    });
    const other = await guarded((tx) =>
      issueAuthenticatedSession(tx, owner.userId, null, now),
    );
    if (other.status !== "issued")
      throw new Error("Synthetic session not issued");
    const foreign = await issue(now);
    await withManagementServer(
      { kind: "web", origin: webOrigin },
      () => now,
      async (base) => {
        const csrf = (
          await (await webRequest(base, "csrf", first.refreshToken)).json()
        ).csrfToken;
        const wrongCsrf = (
          await (await webRequest(base, "csrf", foreign.refreshToken)).json()
        ).csrfToken;
        const accessCookie = `__Host-agenda_access=${first.accessToken}`;
        const list = await fetch(`${base}/sessions`, {
          headers: { Origin: webOrigin, Cookie: accessCookie },
        });
        expect(list.status).toBe(200);
        expect(list.headers.get("cache-control")).toContain("no-store");
        const body = await list.json();
        expect(
          body.sessions.map((session: { id: string }) => session.id).sort(),
        ).toEqual([first.sessionId, other.sessionId].sort());
        for (const session of body.sessions) {
          expect(Object.keys(session).sort()).toEqual([
            "deviceLabel",
            "id",
            "lastActivityAt",
          ]);
        }
        const remove = (id: string, csrfValue: string) =>
          fetch(`${base}/sessions/${id}`, {
            method: "DELETE",
            headers: {
              Origin: webOrigin,
              Cookie: accessCookie,
              "X-Agenda-CSRF": csrfValue,
            },
          });
        expect((await remove(other.sessionId, wrongCsrf)).status).toBe(403);
        expect((await remove(foreign.sessionId, csrf)).status).toBe(404);
        expect(
          (
            await prisma.authSession.findUniqueOrThrow({
              where: { id: foreign.sessionId },
            })
          ).revokedAt,
        ).toBeNull();
        expect((await remove(other.sessionId, csrf)).status).toBe(503);
        expect((await remove(first.sessionId, csrf)).status).toBe(503);
        expect(
          (await webRequest(base, "csrf", other.refreshToken)).status,
        ).toBe(200);
        expect(
          await guarded((tx) =>
            authenticateAccessToken(tx, other.accessToken, now),
          ),
        ).not.toBeNull();
      },
    );
  });

  it("uses a mobile access token and rejects browser signals", async () => {
    const now = new Date();
    const session = await issue(now);
    await withManagementServer(
      { kind: "mobile" },
      () => now,
      async (base) => {
        expect(
          (
            await mobileSessionRequest(
              base,
              "sessions",
              session.accessToken,
              "GET",
              { Cookie: "x=y" },
            )
          ).status,
        ).toBe(403);
        const list = await mobileSessionRequest(
          base,
          "sessions",
          session.accessToken,
          "GET",
        );
        expect(list.status).toBe(200);
        expect(
          JSON.parse(list.body).sessions.map((item: { id: string }) => item.id),
        ).toEqual([session.sessionId]);
        expect(
          (
            await mobileSessionRequest(
              base,
              `sessions/${session.sessionId}`,
              session.accessToken,
              "DELETE",
            )
          ).status,
        ).toBe(503);
        expect(
          (
            await mobileSessionRequest(
              base,
              "sessions",
              session.accessToken,
              "GET",
            )
          ).status,
        ).toBe(200);
      },
    );
  });

  it.each([
    { expiring: "caller", expectedStatus: 401 },
    { expiring: "target", expectedStatus: 404 },
  ])(
    "does not revoke a session when the $expiring expires while waiting for the target lock",
    async ({ expiring, expectedStatus }) => {
      const now = new Date();
      const targetExpiresAt = new Date(now.getTime() + 1_000);
      const current = await issue(now);
      const owner = await prisma.authSession.findUniqueOrThrow({
        where: { id: current.sessionId },
      });
      const target = await guarded((tx) =>
        issueAuthenticatedSession(tx, owner.userId, null, now),
      );
      if (target.status !== "issued")
        throw new Error("Synthetic session not issued");
      if (expiring === "target") {
        await prisma.authSession.update({
          where: { id: target.sessionId },
          data: {
            expiresAt: targetExpiresAt,
            accessExpiresAt: targetExpiresAt,
          },
        });
      }
      let currentTime = now;
      await withManagementServer(
        { kind: "web", origin: webOrigin },
        () => currentTime,
        async (base) => {
          const csrf = (
            await (await webRequest(base, "csrf", current.refreshToken)).json()
          ).csrfToken;
          let releaseLock!: () => void;
          let reportLocked!: (pid: number) => void;
          const release = new Promise<void>((resolve) => {
            releaseLock = resolve;
          });
          const locked = new Promise<number>((resolve) => {
            reportLocked = resolve;
          });
          const holder = prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${target.sessionId}::uuid FOR UPDATE`;
            const [backend] = await tx.$queryRaw<
              Array<{ pid: number }>
            >`SELECT pg_backend_pid() AS pid`;
            reportLocked(backend!.pid);
            await release;
          });
          let pending: Promise<Response> | undefined;
          try {
            const holderPid = await Promise.race([
              locked,
              holder.then(() => {
                throw new Error("Lock ended early");
              }),
            ]);
            pending = fetch(`${base}/sessions/${target.sessionId}`, {
              method: "DELETE",
              headers: {
                Origin: webOrigin,
                Cookie: `__Host-agenda_access=${current.accessToken}`,
                "X-Agenda-CSRF": csrf,
              },
            });
            const deadline = Date.now() + 3_000;
            let blocked = false;
            while (Date.now() < deadline) {
              const [state] = await prisma.$queryRaw<
                Array<{ blocked: boolean }>
              >`
            SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE ${holderPid}::int = ANY(pg_blocking_pids(pid))) AS blocked
          `;
              if (state?.blocked) {
                blocked = true;
                break;
              }
              await delay(10);
            }
            expect(blocked).toBe(true);
            currentTime =
              expiring === "target"
                ? targetExpiresAt
                : new Date(now.getTime() + 15 * 60_000);
            releaseLock();
            await holder;
            expect((await pending).status).toBe(expectedStatus);
            expect(
              (
                await prisma.authSession.findUniqueOrThrow({
                  where: { id: target.sessionId },
                })
              ).revokedAt,
            ).toBeNull();
          } finally {
            releaseLock();
            await Promise.allSettled(pending ? [holder, pending] : [holder]);
          }
        },
      );
    },
  );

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
          await guarded((tx) =>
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
        const audit = await prisma.$queryRaw<
          Array<{
            owner_id: string;
            actor_user_id: string | null;
            actor_session_id: string | null;
            action: string;
          }>
        >`
          SELECT owner_id, actor_user_id, actor_session_id, action
          FROM session_security_audit
          WHERE session_id = ${session.sessionId}::uuid AND action = 'LOGOUT'
        `;
        expect(audit).toHaveLength(1);
        expect(audit[0]!.actor_user_id).toBe(audit[0]!.owner_id);
        expect(audit[0]!.actor_session_id).toBe(session.sessionId);
        expect(
          await guarded((tx) =>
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
          await guarded((tx) =>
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
          await guarded((tx) =>
            authenticateAccessToken(tx, issued.accessToken, now),
          ),
        ).toBeNull();
        const replayEvents = await prisma.$queryRaw<
          Array<{
            actor_user_id: string | null;
            actor_session_id: string | null;
          }>
        >`
          SELECT actor_user_id, actor_session_id FROM session_security_audit
          WHERE session_id = ${session.sessionId}::uuid AND action = 'REFRESH_REPLAY'
        `;
        expect(replayEvents).toEqual([
          { actor_user_id: null, actor_session_id: null },
        ]);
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
          await guarded((tx) =>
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
        journal: journal(),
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
          await guarded((tx) =>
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
