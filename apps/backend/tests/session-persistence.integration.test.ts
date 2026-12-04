import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
const sessionIds = [randomUUID(), randomUUID()];

beforeAll(async () => {
  await prisma.user.create({ data: { id: userId } });
});
afterAll(async () => {
  await prisma.refreshToken.deleteMany({
    where: { sessionId: { in: sessionIds } },
  });
  await prisma.authSession.deleteMany({ where: { id: { in: sessionIds } } });
  await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
});

describe("PostgreSQL authenticated session persistence", () => {
  it("stores token digests and enforces 15-minute and 30-day ceilings", async () => {
    const now = Date.now();
    const created = await prisma.authSession.create({
      data: {
        id: sessionIds[0],
        userId,
        refreshFamilyId: randomUUID(),
        accessTokenDigest: "a".repeat(64),
        accessIssuedAt: new Date(now),
        accessExpiresAt: new Date(now + 14 * 60_000),
        createdAt: new Date(now),
        lastActivityAt: new Date(now),
        expiresAt: new Date(now + 30 * 24 * 60 * 60_000 - 1000),
      },
    });
    expect(created).toMatchObject({
      id: sessionIds[0],
      userId,
      revokedAt: null,
      accessTokenDigest: "a".repeat(64),
    });

    await expect(
      prisma.authSession.create({
        data: {
          id: sessionIds[1],
          userId,
          refreshFamilyId: randomUUID(),
          accessTokenDigest: "not-a-digest",
          accessExpiresAt: new Date(now + 16 * 60_000),
          createdAt: new Date(now),
          lastActivityAt: new Date(now),
          expiresAt: new Date(now + 31 * 24 * 60 * 60_000),
        },
      }),
    ).rejects.toThrow();
  });

  it("keeps refresh-token digests unique and attached to their session", async () => {
    const now = Date.now();
    await prisma.refreshToken.create({
      data: {
        id: randomUUID(),
        sessionId: sessionIds[0],
        digest: "b".repeat(64),
        createdAt: new Date(now),
      },
    });
    await expect(
      prisma.refreshToken.create({
        data: {
          id: randomUUID(),
          sessionId: sessionIds[0],
          digest: "b".repeat(64),
          createdAt: new Date(now),
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.refreshToken.create({
        data: {
          id: randomUUID(),
          sessionId: sessionIds[0],
          digest: "c".repeat(64),
          createdAt: new Date(now),
        },
      }),
    ).rejects.toThrow();
    await prisma.refreshToken.update({
      where: { digest: "b".repeat(64) },
      data: { consumedAt: new Date(now) },
    });
    await expect(
      prisma.refreshToken.create({
        data: {
          id: randomUUID(),
          sessionId: sessionIds[0],
          digest: "c".repeat(64),
          createdAt: new Date(now),
        },
      }),
    ).resolves.toMatchObject({ digest: "c".repeat(64) });
  });
});
