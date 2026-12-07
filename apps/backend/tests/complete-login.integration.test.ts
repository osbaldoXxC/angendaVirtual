import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { completeLoginAndIssueSession } from "../src/complete-login.js";
import { digestLoginCode, generateLoginCode } from "../src/login-code.js";
import { digestRefreshToken } from "../src/refresh-token.js";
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
const userId = randomUUID();
const hmacKey = Buffer.alloc(32, 7);

beforeAll(async () => prisma.user.create({ data: { id: userId } }));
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
afterAll(async () => {
  await prisma.loginChallenge.deleteMany({ where: { userId } });
  await prisma.refreshToken.deleteMany({ where: { session: { userId } } });
  await prisma.authSession.deleteMany({ where: { userId } });
  await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
});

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
    ).toEqual({ status: "selection-required" });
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
});
