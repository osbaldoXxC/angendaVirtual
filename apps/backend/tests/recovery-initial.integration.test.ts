import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { completeLoginAndIssueSession } from "../src/complete-login.js";
import { digestLoginCode, generateLoginCode } from "../src/login-code.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import {
  authenticateAccessToken,
  revokeOwnedSession,
} from "../src/session-tokens.js";
import { digestRecoveryCode } from "../src/recovery-codes.js";
import { issueInitialRecoveryCodeSet } from "../src/recovery-code-store.js";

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
const userIds: string[] = [];
const sessionIds: string[] = [];
const challengeIds: string[] = [];
const hmacKey = Buffer.alloc(32, 7);

afterAll(async () => {
  await prisma.recoveryCode.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.loginChallenge.deleteMany({
    where: { id: { in: challengeIds } },
  });
  await prisma.refreshToken.deleteMany({
    where: { sessionId: { in: sessionIds } },
  });
  await prisma.authSession.deleteMany({ where: { id: { in: sessionIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
  hmacKey.fill(0);
});

async function createUser() {
  const userId = randomUUID();
  userIds.push(userId);
  await prisma.user.create({ data: { id: userId } });
  return userId;
}

async function issueSession(userId: string, now: Date) {
  const id = randomUUID();
  const code = generateLoginCode();
  const attemptToken = generateOpaqueToken();
  challengeIds.push(id);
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
  const result = await completeLoginAndIssueSession(
    prisma,
    id,
    attemptToken,
    code,
    hmacKey,
    null,
    now,
  );
  expect(result.status).toBe("issued");
  if (result.status !== "issued")
    throw new Error("Synthetic LOGIN did not issue a session");
  sessionIds.push(result.sessionId);
  return result;
}

describe("initial recovery codes (synthetic PostgreSQL)", () => {
  it("requires an active session before first issuance", async () => {
    const now = new Date("2026-01-02T03:04:05.000Z");
    const userId = await createUser();
    const otherUserId = await createUser();
    const session = await issueSession(userId, now);

    await expect(
      issueInitialRecoveryCodeSet(prisma, null, () => now),
    ).resolves.toBeNull();
    await expect(
      issueInitialRecoveryCodeSet(prisma, "malformed", () => now),
    ).resolves.toBeNull();
    await expect(
      issueInitialRecoveryCodeSet(prisma, generateOpaqueToken(), () => now),
    ).resolves.toBeNull();
    await expect(
      issueInitialRecoveryCodeSet(
        prisma,
        session.accessToken,
        () => new Date(now.getTime() + 15 * 60_000),
      ),
    ).resolves.toBeNull();

    await prisma.$transaction((tx) =>
      revokeOwnedSession(tx, userId, session.sessionId, now),
    );
    await expect(
      issueInitialRecoveryCodeSet(prisma, session.accessToken, () => now),
    ).resolves.toBeNull();
    expect(await prisma.recoveryCode.count({ where: { userId } })).toBe(0);
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    ).toMatchObject({ recoveryInitialIssuedAt: null });

    const otherSession = await issueSession(otherUserId, now);
    const ownerRetry = await issueInitialRecoveryCodeSet(
      prisma,
      otherSession.accessToken,
      () => now,
    );
    expect(ownerRetry).toHaveLength(10);
    expect(
      await prisma.recoveryCode.count({ where: { userId: otherUserId } }),
    ).toBe(10);
  });

  it("issues one ten-code set once and never re-exposes it", async () => {
    const now = new Date("2026-01-02T03:04:05.000Z");
    const userId = await createUser();
    const session = await issueSession(userId, now);
    expect(
      await authenticateAccessToken(prisma, session.accessToken, now),
    ).not.toBeNull();

    const outcomes = await Promise.all(
      Array.from({ length: 8 }, () =>
        issueInitialRecoveryCodeSet(prisma, session.accessToken, () => now),
      ),
    );
    const emitted = outcomes.filter(
      (value): value is string[] => value !== null,
    );
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toHaveLength(10);
    expect(new Set(emitted[0]).size).toBe(10);

    const rows = await prisma.recoveryCode.findMany({ where: { userId } });
    expect(rows).toHaveLength(10);
    expect(rows.map(({ digest }) => digest).sort()).toEqual(
      emitted[0].map(digestRecoveryCode).sort(),
    );
    expect(rows.some(({ digest }) => emitted[0].includes(digest))).toBe(false);
    expect(
      await issueInitialRecoveryCodeSet(prisma, session.accessToken, () => now),
    ).toBeNull();

    await prisma.recoveryCode.deleteMany({ where: { userId } });
    expect(
      await issueInitialRecoveryCodeSet(prisma, session.accessToken, () => now),
    ).toBeNull();
    expect(await prisma.recoveryCode.count({ where: { userId } })).toBe(0);
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    ).toMatchObject({ recoveryInitialIssuedAt: now });
  });

  it("does not issue a first set to an account with recovery history", async () => {
    const now = new Date("2026-01-02T03:04:05.000Z");
    const userId = await createUser();
    const session = await issueSession(userId, now);
    await prisma.recoveryCode.create({
      data: {
        id: randomUUID(),
        userId,
        digest: "a".repeat(64),
        createdAt: now,
      },
    });
    await expect(
      issueInitialRecoveryCodeSet(prisma, session.accessToken, () => now),
    ).resolves.toBeNull();
    expect(await prisma.recoveryCode.count({ where: { userId } })).toBe(1);
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    ).toMatchObject({ recoveryInitialIssuedAt: null });
  });
});
