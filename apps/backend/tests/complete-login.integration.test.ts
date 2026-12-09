import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { completeLoginAndIssueSession as completeLogin } from "../src/complete-login.js";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { digestLoginCode, generateLoginCode } from "../src/login-code.js";
import { digestRefreshToken } from "../src/refresh-token.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";

import { createIntegratedJournalFixture } from "./fixtures/integrated-journal.js";

const { prisma, journal, setup, teardown } = createIntegratedJournalFixture();
const userId = randomUUID();
const hmacKey = Buffer.alloc(32, 7);

const completeLoginAndIssueSession = (
  ...args: Parameters<typeof completeLogin>
) =>
  completeLogin(
    ...(args.slice(0, 7) as Parameters<typeof completeLogin>),
    journal(),
  );

beforeAll(async () => {
  await setup();
  await prisma.user.create({ data: { id: userId } });
});
beforeEach(async () => {
  await prisma.loginChallenge.deleteMany({ where: { userId } });
  const sessions = await prisma.authSession.findMany({
    where: { userId },
    select: { id: true },
  });
  await prisma.refreshToken.deleteMany({
    where: { sessionId: { in: sessions.map(({ id }) => id) } },
  });
  await prisma.authSession.deleteMany({ where: { userId } });
});
afterAll(teardown);

async function createChallenge(now: Date) {
  const id = randomUUID();
  const code = generateLoginCode();
  const attemptToken = generateOpaqueToken();
  await prisma.loginChallenge.create({
    data: {
      id,
      userId,
      codeDigest: digestLoginCode(id, code, hmacKey),
      attemptDigest: digestOpaqueToken(attemptToken),
      createdAt: now,
      expiresAt: new Date(now.getTime() + 10 * 60_000),
    },
  });
  return { id, code, attemptToken };
}

async function createActiveSessions(count: number, now: Date) {
  const ids = Array.from({ length: count }, () => randomUUID());
  await prisma.authSession.createMany({
    data: ids.map((id) => ({
      id,
      userId,
      refreshFamilyId: randomUUID(),
      accessTokenDigest: "b".repeat(64),
      accessIssuedAt: now,
      accessExpiresAt: new Date(now.getTime() + 5 * 60_000),
      createdAt: now,
      lastActivityAt: now,
      expiresAt: new Date(now.getTime() + 24 * 60 * 60_000),
    })),
  });
  return ids;
}

describe("atomic LOGIN completion", () => {
  it("fails closed without authority or with pending journal without consuming the challenge", async () => {
    const now = new Date();
    const challenge = await createChallenge(now);
    const args = [
      prisma,
      challenge.id,
      challenge.attemptToken,
      challenge.code,
      hmacKey,
      null,
      now,
    ] as const;
    await expect(completeLogin(...args)).rejects.toThrow(
      "Journal authority unavailable",
    );
    const pending = {
      id: randomUUID(),
      sessionId: randomUUID(),
      action: "LOGOUT",
      occurredAt: now.toISOString(),
      actorUserId: null,
      actorSessionId: null,
    };
    await writeFile(
      join(journal().directory, `${pending.id}.json`),
      JSON.stringify(pending),
      { mode: 0o600 },
    );
    try {
      await expect(completeLogin(...args, journal())).rejects.toThrow(
        "Journal authority unavailable",
      );
      const saved = await prisma.loginChallenge.findUniqueOrThrow({
        where: { id: challenge.id },
      });
      expect(saved.consumedAt).toBeNull();
    } finally {
      await rm(join(journal().directory, `${pending.id}.json`));
    }
  });
  it("consumes a valid challenge and persists only token digests", async () => {
    const now = new Date();
    const challenge = await createChallenge(now);
    const result = await completeLoginAndIssueSession(
      prisma,
      challenge.id,
      challenge.attemptToken,
      challenge.code,
      hmacKey,
      null,
      now,
    );
    expect(result.status).toBe("issued");
    if (result.status !== "issued") return;
    const session = await prisma.authSession.findUniqueOrThrow({
      where: { id: result.sessionId },
    });
    expect(session.accessTokenDigest).toBe(
      digestOpaqueToken(result.accessToken),
    );
    const refresh = await prisma.refreshToken.findFirstOrThrow({
      where: { sessionId: result.sessionId },
    });
    expect(refresh.digest).toBe(digestRefreshToken(result.refreshToken));
    expect(session.accessTokenDigest).not.toContain(result.accessToken);
    expect(refresh.digest).not.toContain(result.refreshToken);
  });

  it("records an invalid attempt without creating a session", async () => {
    const now = new Date();
    const challenge = await createChallenge(now);
    const incorrectCode =
      challenge.code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA";
    expect(
      await completeLoginAndIssueSession(
        prisma,
        challenge.id,
        challenge.attemptToken,
        incorrectCode,
        hmacKey,
        null,
        now,
      ),
    ).toEqual({ status: "denied" });
    expect(
      (
        await prisma.loginChallenge.findUniqueOrThrow({
          where: { id: challenge.id },
        })
      ).attemptCount,
    ).toBe(1);
    expect(await prisma.authSession.count({ where: { userId } })).toBe(0);
  });

  it("uses the account clock for issuance and requires a live challenge at completion", async () => {
    const verifiedAt = new Date();
    const issuedAt = new Date(verifiedAt.getTime() + 1_000);
    const expiresAt = new Date(verifiedAt.getTime() + 10 * 60_000);

    for (const completedAt of [new Date(expiresAt.getTime() - 1), expiresAt]) {
      const challenge = await createChallenge(verifiedAt);
      const clock = vi
        .fn(() => completedAt)
        .mockReturnValueOnce(verifiedAt)
        .mockReturnValueOnce(issuedAt);
      const result = await completeLoginAndIssueSession(
        prisma,
        challenge.id,
        challenge.attemptToken,
        challenge.code,
        hmacKey,
        null,
        clock,
      );
      if (completedAt === expiresAt) {
        expect(result).toEqual({ status: "denied" });
        expect(await prisma.authSession.count({ where: { userId } })).toBe(1);
        const stored = await prisma.loginChallenge.findUniqueOrThrow({
          where: { id: challenge.id },
        });
        expect(stored.consumedAt).toBeNull();
      } else {
        if (result.status !== "issued")
          throw new Error("Synthetic session was not issued");
        const session = await prisma.authSession.findUniqueOrThrow({
          where: { id: result.sessionId },
        });
        expect(session.accessIssuedAt).toEqual(issuedAt);
      }
    }
  });

  it("creates no session until the original attempt token is supplied", async () => {
    const now = new Date();
    const challenge = await createChallenge(now);
    const outsiderToken = generateOpaqueToken();

    for (const attemptToken of [outsiderToken, undefined, "malformed"]) {
      expect(
        await completeLoginAndIssueSession(
          prisma,
          challenge.id,
          attemptToken,
          challenge.code,
          hmacKey,
          null,
          now,
        ),
      ).toEqual({ status: "denied" });
      expect(await prisma.authSession.count({ where: { userId } })).toBe(0);
    }
    expect(
      (
        await prisma.loginChallenge.findUniqueOrThrow({
          where: { id: challenge.id },
        })
      ).attemptCount,
    ).toBe(0);

    const valid = await completeLoginAndIssueSession(
      prisma,
      challenge.id,
      challenge.attemptToken,
      challenge.code,
      hmacKey,
      null,
      now,
    );
    expect(valid.status).toBe("issued");
    expect(await prisma.authSession.count({ where: { userId } })).toBe(1);
  });

  it("denies a historical challenge without an attempt verifier", async () => {
    const now = new Date();
    const id = randomUUID();
    const code = generateLoginCode();
    const attemptToken = generateOpaqueToken();
    await prisma.loginChallenge.create({
      data: {
        id,
        userId,
        codeDigest: digestLoginCode(id, code, hmacKey),
        attemptDigest: null,
        expiresAt: new Date(now.getTime() + 10 * 60_000),
      },
    });

    expect(
      await completeLoginAndIssueSession(
        prisma,
        id,
        attemptToken,
        code,
        hmacKey,
        null,
        now,
      ),
    ).toEqual({ status: "denied" });
    expect(await prisma.authSession.count({ where: { userId } })).toBe(0);
    expect(
      await prisma.loginChallenge.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({ attemptCount: 0, consumedAt: null, attemptDigest: null });
  });

  it("allows only one concurrent completion of the same challenge", async () => {
    const now = new Date();
    const challenge = await createChallenge(now);
    const results = await Promise.all(
      Array.from({ length: 2 }, () =>
        completeLoginAndIssueSession(
          prisma,
          challenge.id,
          challenge.attemptToken,
          challenge.code,
          hmacKey,
          null,
          now,
        ),
      ),
    );
    expect(results.filter(({ status }) => status === "issued")).toHaveLength(1);
    expect(results.filter(({ status }) => status === "denied")).toHaveLength(1);
    expect(await prisma.authSession.count({ where: { userId } })).toBe(1);
  });

  it("serializes the fifth failed attempt against a correct completion", async () => {
    const now = new Date();
    const challenge = await createChallenge(now);
    await prisma.loginChallenge.update({
      where: { id: challenge.id },
      data: { attemptCount: 4 },
    });
    const wrongCode = challenge.code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA";
    const results = await Promise.all([
      completeLoginAndIssueSession(
        prisma,
        challenge.id,
        challenge.attemptToken,
        challenge.code,
        hmacKey,
        null,
        now,
      ),
      completeLoginAndIssueSession(
        prisma,
        challenge.id,
        challenge.attemptToken,
        wrongCode,
        hmacKey,
        null,
        now,
      ),
    ]);

    const issued = results.filter(({ status }) => status === "issued");
    expect(issued.length).toBeLessThanOrEqual(1);
    const state = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: challenge.id },
    });
    if (issued.length === 1) {
      expect(results.filter(({ status }) => status === "denied")).toHaveLength(
        1,
      );
      expect(state.attemptCount).toBe(4);
      expect(state.consumedAt).not.toBeNull();
      expect(await prisma.authSession.count({ where: { userId } })).toBe(1);
      expect(
        await completeLoginAndIssueSession(
          prisma,
          challenge.id,
          challenge.attemptToken,
          challenge.code,
          hmacKey,
          null,
          now,
        ),
      ).toEqual({ status: "denied" });
    } else {
      expect(results.every(({ status }) => status === "denied")).toBe(true);
      expect(state.attemptCount).toBe(5);
      expect(state.consumedAt).not.toBeNull();
      expect(await prisma.authSession.count({ where: { userId } })).toBe(0);
    }
  });

  it("keeps a valid code reusable when session selection is required", async () => {
    const now = new Date();
    const sessionIds = await createActiveSessions(5, now);
    const challenge = await createChallenge(now);
    const selection = await completeLoginAndIssueSession(
      prisma,
      challenge.id,
      challenge.attemptToken,
      challenge.code,
      hmacKey,
      null,
      now,
    );
    expect(selection.status).toBe("selection-required");
    if (selection.status !== "selection-required")
      throw new Error("selection required");
    expect(selection.sessions).toHaveLength(5);
    expect(selection.sessions.map(({ id }) => id).sort()).toEqual(
      [...sessionIds].sort(),
    );
    for (const session of selection.sessions) {
      expect(Object.keys(session).sort()).toEqual([
        "deviceLabel",
        "id",
        "lastActivityAt",
      ]);
    }
    expect(
      (
        await prisma.loginChallenge.findUniqueOrThrow({
          where: { id: challenge.id },
        })
      ).consumedAt,
    ).toBeNull();
    expect(
      await completeLoginAndIssueSession(
        prisma,
        challenge.id,
        challenge.attemptToken,
        challenge.code,
        hmacKey,
        sessionIds[0]!,
        now,
      ),
    ).toMatchObject({ status: "issued" });
    expect(
      await prisma.authSession.count({ where: { userId, revokedAt: null } }),
    ).toBe(5);
  });

  it("does not reveal sessions if the LOGIN challenge expires while preparing selection", async () => {
    const now = new Date();
    await createActiveSessions(5, now);
    const challenge = await createChallenge(now);
    let clockCalls = 0;
    const clock = () => {
      clockCalls += 1;
      return clockCalls < 4 ? now : new Date(now.getTime() + 10 * 60_000);
    };
    expect(
      await completeLoginAndIssueSession(
        prisma,
        challenge.id,
        challenge.attemptToken,
        challenge.code,
        hmacKey,
        null,
        clock,
      ),
    ).toEqual({ status: "denied" });
    expect(
      await prisma.authSession.count({ where: { userId, revokedAt: null } }),
    ).toBe(5);
    expect(
      (
        await prisma.loginChallenge.findUniqueOrThrow({
          where: { id: challenge.id },
        })
      ).consumedAt,
    ).toBeNull();
  });

  it("does not reveal sessions if LOGIN expires while waiting on the account lock", async () => {
    const now = new Date();
    await createActiveSessions(5, now);
    const challenge = await createChallenge(now);
    let currentTime = now;
    let releaseLock!: () => void;
    let reportLocked!: (pid: number) => void;
    let reportVerified!: () => void;
    const release = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    const locked = new Promise<number>((resolve) => {
      reportLocked = resolve;
    });
    const verified = new Promise<void>((resolve) => {
      reportVerified = resolve;
    });
    const holder = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const [backend] = await tx.$queryRaw<
        Array<{ pid: number }>
      >`SELECT pg_backend_pid() AS pid`;
      reportLocked(backend!.pid);
      await release;
    });
    let pending: Promise<unknown> | undefined;
    try {
      const holderPid = await Promise.race([
        locked,
        holder.then(() => {
          throw new Error("Account lock ended early");
        }),
      ]);
      pending = completeLoginAndIssueSession(
        prisma,
        challenge.id,
        challenge.attemptToken,
        challenge.code,
        hmacKey,
        null,
        () => {
          reportVerified();
          return currentTime;
        },
      );
      await Promise.race([
        verified,
        pending.then(() => {
          throw new Error("LOGIN ended before verification");
        }),
      ]);
      const deadline = Date.now() + 3_000;
      let blocked = false;
      while (Date.now() < deadline) {
        const [state] = await prisma.$queryRaw<Array<{ blocked: boolean }>>`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity
            WHERE ${holderPid}::int = ANY(pg_blocking_pids(pid))
          ) AS blocked
        `;
        if (state?.blocked) {
          blocked = true;
          break;
        }
        await delay(10);
      }
      expect(blocked).toBe(true);
      currentTime = new Date(now.getTime() + 10 * 60_000);
      releaseLock();
      await holder;
      expect(await pending).toEqual({ status: "denied" });
      expect(
        await prisma.authSession.count({ where: { userId, revokedAt: null } }),
      ).toBe(5);
      expect(
        (
          await prisma.loginChallenge.findUniqueOrThrow({
            where: { id: challenge.id },
          })
        ).consumedAt,
      ).toBeNull();
    } finally {
      releaseLock();
      await Promise.allSettled(pending ? [holder, pending] : [holder]);
    }
  });

  it("never reveals selection after exhausting the challenge attempts", async () => {
    const now = new Date();
    await createActiveSessions(5, now);
    const challenge = await createChallenge(now);
    const wrongCode = challenge.code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(
        await completeLoginAndIssueSession(
          prisma,
          challenge.id,
          challenge.attemptToken,
          wrongCode,
          hmacKey,
          null,
          now,
        ),
      ).toEqual({ status: "denied" });
    }
    expect(
      await completeLoginAndIssueSession(
        prisma,
        challenge.id,
        challenge.attemptToken,
        challenge.code,
        hmacKey,
        null,
        now,
      ),
    ).toEqual({ status: "denied" });
    const state = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: challenge.id },
    });
    expect(state.attemptCount).toBe(5);
    expect(state.consumedAt).not.toBeNull();
    expect(
      await prisma.authSession.count({ where: { userId, revokedAt: null } }),
    ).toBe(5);
  });
});
