import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { digestLoginCode } from "../src/login-code.js";
import { verifyAndConsumeLoginChallenge } from "../src/login-challenge.js";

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
const key = Buffer.alloc(32, 0x5a);
const validCode = "ABC23456";

beforeAll(async () => {
  await prisma.user.create({ data: { id: userId } });
});
afterAll(async () => {
  await prisma.loginChallenge.deleteMany({ where: { userId } });
  await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
});

async function seedChallenge(
  id = randomUUID(),
  expiresAt = new Date(Date.now() + 10 * 60_000),
): Promise<string> {
  await prisma.loginChallenge.create({
    data: {
      id,
      userId,
      codeDigest: digestLoginCode(id, validCode, key),
      expiresAt,
    },
  });
  return id;
}

function verify(
  id: string,
  code: unknown,
  now: Date | (() => Date) = () => new Date(),
): Promise<string | null> {
  return prisma.$transaction((transaction) =>
    verifyAndConsumeLoginChallenge(transaction, id, code, key, now),
  );
}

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

  it("consumes a valid code once before 600 seconds and rejects at and after expiry", async () => {
    const now = new Date();
    const id = await seedChallenge(
      randomUUID(),
      new Date(now.getTime() + 600_000),
    );
    expect(await verify(id, validCode, new Date(now.getTime() + 599_999))).toBe(
      userId,
    );
    expect(await verify(id, validCode, now)).toBeNull();

    const expiredId = await seedChallenge(
      randomUUID(),
      new Date(now.getTime() + 600_000),
    );
    expect(
      await verify(expiredId, validCode, new Date(now.getTime() + 600_000)),
    ).toBe(null);
    expect(
      await verify(expiredId, validCode, new Date(now.getTime() + 600_001)),
    ).toBeNull();
  });

  it("rejects malformed and unknown challenge identifiers without granting access", async () => {
    expect(await verify("not-a-uuid", validCode)).toBeNull();
    expect(await verify(randomUUID(), validCode)).toBeNull();
  });

  it("allows a correct code after four failures but locks after the fifth", async () => {
    const id = await seedChallenge();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(await verify(id, "ZZZZZZZZ")).toBeNull();
    }
    expect(await verify(id, validCode)).toBe(userId);

    const lockedId = await seedChallenge();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await verify(lockedId, "ZZZZZZZZ")).toBeNull();
    }
    expect(await verify(lockedId, validCode)).toBeNull();
  });

  it("serializes concurrent failed attempts and valid consumption", async () => {
    const failuresId = await seedChallenge();
    await Promise.all(
      Array.from({ length: 8 }, () => verify(failuresId, "ZZZZZZZZ")),
    );
    const failed = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: failuresId },
    });
    expect(failed.attemptCount).toBe(5);
    expect(failed.consumedAt).not.toBeNull();

    const raceId = await seedChallenge();
    const results = await Promise.all([
      verify(raceId, validCode),
      verify(raceId, "ZZZZZZZZ"),
    ]);
    expect(results.filter((result) => result === userId)).toHaveLength(1);
    const raced = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: raceId },
    });
    expect(raced.consumedAt).not.toBeNull();
  });

  it("checks expiry after waiting to acquire the challenge lock", async () => {
    const id = await seedChallenge();
    let announceLock!: () => void;
    const lockAcquired = new Promise<void>((resolve) => {
      announceLock = resolve;
    });
    const blocker = prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT id FROM login_challenges WHERE id = ${id}::uuid FOR UPDATE`;
      await transaction.$executeRaw`UPDATE login_challenges SET expires_at = ${new Date(Date.now() + 150)} WHERE id = ${id}::uuid`;
      announceLock();
      return new Promise<void>((resolve) => setTimeout(resolve, 300));
    });
    await lockAcquired;
    const pending = verify(id, validCode, () => new Date());
    await blocker;
    expect(await pending).toBeNull();
    expect(
      await prisma.loginChallenge.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({ consumedAt: null, attemptCount: 0 });
  });

  it("rolls back code consumption with the caller's session transaction", async () => {
    const id = await seedChallenge();
    await expect(
      prisma.$transaction(async (transaction) => {
        expect(
          await verifyAndConsumeLoginChallenge(
            transaction,
            id,
            validCode,
            key,
            new Date(),
          ),
        ).toBe(userId);
        throw new Error("synthetic session creation failure");
      }),
    ).rejects.toThrow("synthetic session creation failure");
    expect(
      await prisma.loginChallenge.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({ consumedAt: null, attemptCount: 0 });
    expect(await verify(id, validCode)).toBe(userId);
  });
});
