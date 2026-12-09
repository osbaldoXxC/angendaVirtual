import { withExperimentalJournalGuard } from "../src/durable-experimental-closure.js";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { completeLoginAndIssueSession as completeLogin } from "../src/complete-login.js";
import { digestLoginCode, generateLoginCode } from "../src/login-code.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import {
  authenticateAccessToken,
  revokeOwnedSession,
} from "../src/session-tokens.js";
import { digestRecoveryCode } from "../src/recovery-codes.js";
import { issueInitialRecoveryCodeSet as issueInitial } from "../src/recovery-code-store.js";

import { createIntegratedJournalFixture } from "./fixtures/integrated-journal.js";

const { prisma, journal, setup, teardown } = createIntegratedJournalFixture();
const completeLoginAndIssueSession = (
  ...args: Parameters<typeof completeLogin>
) =>
  completeLogin(
    ...(args.slice(0, 7) as Parameters<typeof completeLogin>),
    journal(),
  );
async function guarded<T>(
  work: Parameters<typeof withExperimentalJournalGuard<T>>[0]["work"],
): Promise<T> {
  const result = await withExperimentalJournalGuard({ ...journal(), work });
  if (result.status !== "ok") throw new Error("Journal unavailable");
  return result.value;
}
beforeAll(setup);
const issueInitialRecoveryCodeSet = (
  client: typeof prisma,
  token: unknown,
  clock: () => Date,
) => issueInitial(client, token, clock, journal());
const hmacKey = Buffer.alloc(32, 7);

afterAll(async () => {
  hmacKey.fill(0);
  await teardown();
});

async function createUser() {
  const userId = randomUUID();
  await prisma.user.create({ data: { id: userId } });
  return userId;
}

async function issueSession(userId: string, now: Date) {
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

    await guarded((tx) =>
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
      await guarded((tx) =>
        authenticateAccessToken(tx, session.accessToken, now),
      ),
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
