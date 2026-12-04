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
const challengeId = randomUUID();

beforeAll(async () => {
  await prisma.user.create({ data: { id: userId } });
});
afterAll(async () => {
  await prisma.loginChallenge.deleteMany({ where: { userId } });
  await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
});

describe("PostgreSQL login challenge persistence", () => {
  it("stores only a digest and bounded attempt state", async () => {
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + 10 * 60_000);
    const challenge = await prisma.loginChallenge.create({
      data: {
        id: challengeId,
        userId,
        codeDigest: "a".repeat(64),
        expiresAt,
      },
    });
    expect(challenge).toMatchObject({
      id: challengeId,
      userId,
      attemptCount: 0,
      consumedAt: null,
    });
  });

  it("rejects malformed digests and attempts above five", async () => {
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    await expect(
      prisma.loginChallenge.create({
        data: {
          id: randomUUID(),
          userId,
          codeDigest: "not-a-digest",
          expiresAt,
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.loginChallenge.create({
        data: {
          id: randomUUID(),
          userId,
          codeDigest: "b".repeat(64),
          attemptCount: 6,
          expiresAt,
        },
      }),
    ).rejects.toThrow();
  });

  it("enforces account existence and restricts deletion while referenced", async () => {
    await expect(
      prisma.loginChallenge.create({
        data: {
          id: randomUUID(),
          userId: randomUUID(),
          codeDigest: "c".repeat(64),
          expiresAt: new Date(Date.now() + 10 * 60_000),
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.user.delete({ where: { id: userId } }),
    ).rejects.toMatchObject({
      code: "P2003",
    });
  });
});
