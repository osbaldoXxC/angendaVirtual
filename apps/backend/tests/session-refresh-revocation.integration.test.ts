import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { rotateSessionTokens } from "../src/session-refresh.js";
import { revokeAllUserSessions } from "../src/session-revocation.js";
import { authenticateAccessToken, issueAuthenticatedSession } from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("Synthetic database consent and DATABASE_URL are required");
}
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test") {
  throw new Error("Integration tests require the isolated local agenda_test database");
}
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const consumer = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const userIds: string[] = [];

afterAll(async () => {
  await prisma.refreshToken.deleteMany({ where: { session: { userId: { in: userIds } } } });
  await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await Promise.all([prisma.$disconnect(), consumer.$disconnect()]);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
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

describe("refresh and revocation serialize on the session", () => {
  it.each(["revoke", "refresh"] as const)(
    "invalidates all tokens when %s commits first",
    async (first) => {
      const userId = randomUUID();
      userIds.push(userId);
      await prisma.user.create({ data: { id: userId } });
      const issued = await prisma.$transaction((tx) => issueAuthenticatedSession(tx, userId, null, new Date()));
      expect(issued.status).toBe("issued");
      if (issued.status !== "issued") throw new Error("Session not issued");

      const ready = deferred<number>();
      const release = deferred<void>();
      const blockedPid = deferred<number>();
      const holder = prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
        const result = first === "revoke"
          ? await revokeAllUserSessions(tx, userId, new Date())
          : await rotateSessionTokens(tx, issued.refreshToken, () => new Date());
        ready.resolve(pid);
        await release.promise;
        return result;
      }, { timeout: 10000 });
      let contender: ReturnType<typeof consumer.$transaction> | undefined;
      let firstResult: Awaited<typeof holder>;
      let secondResult: Awaited<typeof holder>;
      try {
        const holderPid = await Promise.race([
          ready.promise,
          holder.then(() => { throw new Error("Holder finished before becoming ready"); }),
        ]);
        const contenderTransaction = consumer.$transaction(async (tx) => {
          const [{ pid }] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
          blockedPid.resolve(pid);
          return first === "revoke"
            ? rotateSessionTokens(tx, issued.refreshToken, () => new Date())
            : revokeAllUserSessions(tx, userId, new Date());
        }, { timeout: 10000 });
        contender = contenderTransaction;
        const contenderPid = await Promise.race([
          blockedPid.promise,
          contenderTransaction.then(() => { throw new Error("Contender finished before reporting its PID"); }),
        ]);
        await waitForBlock(contenderPid, holderPid);
        release.resolve();
        [firstResult, secondResult] = await Promise.all([holder, contenderTransaction]);
      } finally {
        release.resolve();
        await Promise.allSettled(contender ? [holder, contender] : [holder]);
      }
      const rotated = first === "refresh" ? firstResult : secondResult;
      expect(first === "revoke" ? firstResult : secondResult).toBe(1);
      if (first === "revoke") expect(rotated).toBeNull();
      else expect(rotated).not.toBeNull();
      const session = await prisma.authSession.findUniqueOrThrow({ where: { id: issued.sessionId } });
      expect(session.revokedAt).not.toBeNull();
      expect(await prisma.$transaction((tx) => authenticateAccessToken(tx, issued.accessToken, new Date()))).toBeNull();
      if (rotated !== null && typeof rotated === "object") {
        expect(await prisma.$transaction((tx) => authenticateAccessToken(tx, rotated.accessToken, new Date()))).toBeNull();
        expect(await prisma.$transaction((tx) => rotateSessionTokens(tx, rotated.refreshToken, new Date()))).toBeNull();
      }
    },
    15000,
  );
});
