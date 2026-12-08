import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { completeLoginAndIssueSession } from "../src/complete-login.js";
import { digestLoginCode, generateLoginCode } from "../src/login-code.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import { rotateSessionTokens } from "../src/session-refresh.js";
import {
  authenticateAccessToken,
  issueAuthenticatedSession,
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
const consumer = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const userIds: string[] = [];

afterAll(async () => {
  await prisma.loginChallenge.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.refreshToken.deleteMany({
    where: { session: { userId: { in: userIds } } },
  });
  await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await Promise.all([prisma.$disconnect(), consumer.$disconnect()]);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function waitForBlock(consumerPid: number, holderPid: number) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const [state] = await prisma.$queryRaw<Array<{ blocked: boolean }>>`
      SELECT ${holderPid}::int = ANY(pg_blocking_pids(${consumerPid}::int)) AS blocked
    `;
    if (state?.blocked) return;
    await setTimeout(10);
  }
  throw new Error("Session consumer did not block on the expected holder");
}

describe("session expiry evaluated after row lock (AP475/AP476)", () => {
  it.each(["access", "refresh"] as const)(
    "rejects %s expiring while blocked",
    async (kind) => {
      const userId = randomUUID();
      userIds.push(userId);
      await prisma.user.create({ data: { id: userId } });
      const issuedAt = new Date();
      const issued = await prisma.$transaction((tx) =>
        issueAuthenticatedSession(tx, userId, null, issuedAt),
      );
      expect(issued.status).toBe("issued");
      if (issued.status !== "issued")
        throw new Error("Synthetic session was not issued");
      const before = await prisma.authSession.findUniqueOrThrow({
        where: { id: issued.sessionId },
      });
      const expiresAt =
        kind === "access" ? before.accessExpiresAt : before.expiresAt;
      let clock = new Date(expiresAt.getTime() - 1);
      const locked = deferred<number>();
      const release = deferred<void>();
      const started = deferred<number>();
      const holder = prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${issued.sessionId}::uuid FOR UPDATE`;
        const [backend] = await tx.$queryRaw<
          Array<{ pid: number }>
        >`SELECT pg_backend_pid() AS pid`;
        locked.resolve(backend!.pid);
        await release.promise;
      });
      void holder.catch(() => undefined);
      let pending: Promise<unknown> | undefined;
      try {
        const holderPid = await Promise.race([
          locked.promise,
          holder.then(() => {
            throw new Error("Holder ended before lock");
          }),
        ]);
        pending = consumer.$transaction(async (tx) => {
          const [backend] = await tx.$queryRaw<
            Array<{ pid: number }>
          >`SELECT pg_backend_pid() AS pid`;
          started.resolve(backend!.pid);
          return kind === "access"
            ? authenticateAccessToken(tx, issued.accessToken, () => clock)
            : rotateSessionTokens(tx, issued.refreshToken, () => clock);
        });
        void pending.catch(() => undefined);
        const consumerPid = await Promise.race([
          started.promise,
          pending.then(() => {
            throw new Error("Consumer ended before PID");
          }),
        ]);
        await waitForBlock(consumerPid, holderPid);
        clock = expiresAt;
        release.resolve();
        await holder;
        expect(await pending).toBeNull();
        const after = await prisma.authSession.findUniqueOrThrow({
          where: { id: issued.sessionId },
        });
        expect(after).toEqual(before);
        const refreshes = await prisma.refreshToken.findMany({
          where: { sessionId: issued.sessionId },
        });
        expect(refreshes).toHaveLength(1);
        expect(refreshes[0]!.consumedAt).toBeNull();
      } finally {
        release.resolve();
        await Promise.allSettled(pending ? [holder, pending] : [holder]);
      }
    },
  );

  it("uses the post-lock clock when an active session expires during issuance", async () => {
    const userId = randomUUID();
    userIds.push(userId);
    await prisma.user.create({ data: { id: userId } });
    const issuedAt = new Date();
    for (let index = 0; index < 5; index += 1) {
      const startedAt = new Date(issuedAt.getTime() + index * 1000);
      const result = await prisma.$transaction((tx) =>
        issueAuthenticatedSession(tx, userId, null, startedAt),
      );
      expect(result.status).toBe("issued");
    }
    const { expiresAt } = await prisma.authSession.findFirstOrThrow({
      where: { userId },
      orderBy: { expiresAt: "asc" },
      select: { expiresAt: true },
    });
    let clock = new Date(expiresAt.getTime() - 1);
    const challengeId = randomUUID();
    const code = generateLoginCode();
    const attemptToken = generateOpaqueToken();
    const hmacKey = Buffer.alloc(32, 7);
    await prisma.loginChallenge.create({
      data: {
        id: challengeId,
        userId,
        codeDigest: digestLoginCode(challengeId, code, hmacKey),
        attemptDigest: digestOpaqueToken(attemptToken),
        createdAt: clock,
        expiresAt: new Date(clock.getTime() + 10 * 60_000),
      },
    });
    const locked = deferred<number>();
    const release = deferred<void>();
    const holder = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const [backend] = await tx.$queryRaw<
        Array<{ pid: number }>
      >`SELECT pg_backend_pid() AS pid`;
      locked.resolve(backend!.pid);
      await release.promise;
    });
    void holder.catch(() => undefined);
    let pending: Promise<unknown> | undefined;
    try {
      const holderPid = await Promise.race([
        locked.promise,
        holder.then(() => {
          throw new Error("Holder ended before lock");
        }),
      ]);
      // Identify the consumer backend by the blocked account lock instead of
      // opening a separate transaction around the production login flow.
      const issuance = completeLoginAndIssueSession(
        consumer,
        challengeId,
        attemptToken,
        code,
        hmacKey,
        null,
        () => clock,
      );
      pending = issuance;
      void issuance.catch(() => undefined);
      const deadline = Date.now() + 3000;
      let blocked = false;
      while (Date.now() < deadline) {
        const rows = await prisma.$queryRaw<Array<{ pid: number }>>`
          SELECT pid FROM pg_stat_activity
          WHERE ${holderPid}::int = ANY(pg_blocking_pids(pid))
            AND query LIKE '%SELECT id FROM users%'
        `;
        if (rows.length > 0) {
          blocked = true;
          break;
        }
        await setTimeout(10);
      }
      expect(blocked, "LOGIN did not block on the account row").toBe(true);
      clock = expiresAt;
      release.resolve();
      await holder;
      const result = await issuance;
      expect(result.status).toBe("issued");
      if (result.status !== "issued")
        throw new Error("Expected a new session");
      const session = await prisma.authSession.findUniqueOrThrow({
        where: { id: result.sessionId },
      });
      expect(session.createdAt).toEqual(expiresAt);
      expect(session.accessIssuedAt).toEqual(expiresAt);
      expect(
        await prisma.authSession.count({
          where: { userId, revokedAt: null, expiresAt: { gt: expiresAt } },
        }),
      ).toBe(5);
    } finally {
      release.resolve();
      await Promise.allSettled(pending ? [holder, pending] : [holder]);
    }
  });
});
