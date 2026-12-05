import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { generateOpaqueToken } from "../src/opaque-token.js";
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
const userIds: string[] = [];
const sessionIds: string[] = [];

afterAll(async () => {
  await prisma.refreshToken.deleteMany({
    where: { sessionId: { in: sessionIds } },
  });
  await prisma.authSession.deleteMany({ where: { id: { in: sessionIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

async function createUser(): Promise<string> {
  const userId = randomUUID();
  await prisma.user.create({ data: { id: userId } });
  userIds.push(userId);
  return userId;
}

async function issue(userId: string, now: Date) {
  const result = await prisma.$transaction((transaction) =>
    issueAuthenticatedSession(transaction, userId, null, now),
  );
  if (result.status === "issued") sessionIds.push(result.sessionId);
  return result;
}

async function authenticate(token: unknown) {
  return prisma.$transaction((transaction) =>
    authenticateAccessToken(transaction, token, new Date()),
  );
}

async function rotate(token: unknown, now = new Date()) {
  return prisma.$transaction((transaction) =>
    rotateSessionTokens(transaction, token, now),
  );
}

describe("refresh rotation and replay detection", () => {
  it("rotates once, preserves absolute expiry and revokes on replay", async () => {
    const userId = await createUser();
    const now = new Date();
    const issued = await issue(userId, now);
    expect(issued.status).toBe("issued");
    if (issued.status !== "issued") return;
    const originalExpiry = (
      await prisma.authSession.findUniqueOrThrow({
        where: { id: issued.sessionId },
      })
    ).expiresAt;

    const rotated = await rotate(
      issued.refreshToken,
      new Date(now.getTime() + 1000),
    );
    expect(rotated).not.toBeNull();
    if (rotated === null) return;
    expect(await authenticate(issued.accessToken)).toBeNull();
    expect(await authenticate(rotated.accessToken)).not.toBeNull();
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: issued.sessionId },
        })
      ).expiresAt,
    ).toEqual(originalExpiry);

    expect(await rotate(issued.refreshToken)).toBeNull();
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: issued.sessionId },
        })
      ).revokedAt,
    ).not.toBeNull();
    expect(await authenticate(rotated.accessToken)).toBeNull();
  });

  it("rejects malformed, unknown and expired refresh tokens", async () => {
    expect(await rotate(42)).toBeNull();
    expect(await rotate("malformed-token")).toBeNull();
    expect(await rotate(generateOpaqueToken())).toBeNull();
    const userId = await createUser();
    const now = new Date();
    const issued = await issue(userId, now);
    expect(issued.status).toBe("issued");
    if (issued.status !== "issued") return;
    expect(
      await rotate(
        issued.refreshToken,
        new Date(now.getTime() + 30 * 86400_000),
      ),
    ).toBeNull();
  });

  it("serializes concurrent reuse as replay and revokes the family", async () => {
    const userId = await createUser();
    const issued = await issue(userId, new Date());
    expect(issued.status).toBe("issued");
    if (issued.status !== "issued") return;

    const results = await Promise.all([
      rotate(issued.refreshToken),
      rotate(issued.refreshToken),
    ]);
    expect(results.filter((result) => result !== null)).toHaveLength(1);
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: issued.sessionId },
        })
      ).revokedAt,
    ).not.toBeNull();
  });
});
