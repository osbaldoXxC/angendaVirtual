import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { digestLoginCode } from "../src/login-code.js";
import { verifyAndConsumeLoginChallenge } from "../src/login-challenge.js";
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
  attemptToken = generateOpaqueToken(),
): Promise<{ id: string; attemptToken: string }> {
  await prisma.loginChallenge.create({
    data: {
      id,
      userId,
      codeDigest: digestLoginCode(id, validCode, key),
      attemptDigest: digestOpaqueToken(attemptToken),
      expiresAt,
    },
  });
  return { id, attemptToken };
}

function verify(
  id: string,
  attemptToken: unknown,
  code: unknown,
  now: Date | (() => Date) = () => new Date(),
): Promise<string | null> {
  return prisma.$transaction((transaction) =>
    verifyAndConsumeLoginChallenge(
      transaction,
      id,
      attemptToken,
      code,
      key,
      now,
    ),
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
        attemptDigest: digestOpaqueToken(generateOpaqueToken()),
        expiresAt,
      },
    });
    expect(challenge).toMatchObject({
      id: challengeId,
      userId,
      attemptDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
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
    const challenge = await seedChallenge(
      randomUUID(),
      new Date(now.getTime() + 600_000),
    );
    expect(
      await verify(
        challenge.id,
        challenge.attemptToken,
        validCode,
        new Date(now.getTime() + 599_999),
      ),
    ).toBe(userId);
    expect(
      await verify(challenge.id, challenge.attemptToken, validCode, now),
    ).toBeNull();

    const expired = await seedChallenge(
      randomUUID(),
      new Date(now.getTime() + 600_000),
    );
    expect(
      await verify(
        expired.id,
        expired.attemptToken,
        validCode,
        new Date(now.getTime() + 600_000),
      ),
    ).toBe(null);
    expect(
      await verify(
        expired.id,
        expired.attemptToken,
        validCode,
        new Date(now.getTime() + 600_001),
      ),
    ).toBeNull();
  });

  it("rejects malformed and unknown challenge identifiers without granting access", async () => {
    const attemptToken = generateOpaqueToken();
    expect(await verify("not-a-uuid", attemptToken, validCode)).toBeNull();
    expect(await verify(randomUUID(), attemptToken, validCode)).toBeNull();
  });

  it("binds the code to the original authentication attempt before recording failures", async () => {
    const challenge = await seedChallenge();
    const before = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: challenge.id },
    });
    const outsiderToken = generateOpaqueToken();

    expect(await verify(challenge.id, outsiderToken, validCode)).toBeNull();
    expect(await verify(challenge.id, undefined, validCode)).toBeNull();
    expect(await verify(challenge.id, "malformed", validCode)).toBeNull();

    const after = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: challenge.id },
    });
    expect(after.attemptCount).toBe(before.attemptCount);
    expect(after.consumedAt).toBeNull();
    expect(await verify(challenge.id, challenge.attemptToken, validCode)).toBe(
      userId,
    );
  });

  it("denies historical challenges without an attempt verifier without mutating them", async () => {
    const id = randomUUID();
    await prisma.loginChallenge.create({
      data: {
        id,
        userId,
        codeDigest: digestLoginCode(id, validCode, key),
        attemptDigest: null,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    const attemptToken = generateOpaqueToken();

    expect(await verify(id, attemptToken, validCode)).toBeNull();
    expect(await verify(id, attemptToken, "ZZZZZZZZ")).toBeNull();
    expect(
      await prisma.loginChallenge.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({ attemptCount: 0, consumedAt: null, attemptDigest: null });
  });

  it("allows a correct code after four failures but locks after the fifth", async () => {
    const challenge = await seedChallenge();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(
        await verify(challenge.id, challenge.attemptToken, "ZZZZZZZZ"),
      ).toBeNull();
    }
    expect(await verify(challenge.id, challenge.attemptToken, validCode)).toBe(
      userId,
    );

    const locked = await seedChallenge();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(
        await verify(locked.id, locked.attemptToken, "ZZZZZZZZ"),
      ).toBeNull();
    }
    expect(await verify(locked.id, locked.attemptToken, validCode)).toBeNull();
  });

  it("serializes concurrent failed attempts and valid consumption", async () => {
    const failures = await seedChallenge();
    await Promise.all(
      Array.from({ length: 8 }, () =>
        verify(failures.id, failures.attemptToken, "ZZZZZZZZ"),
      ),
    );
    const failed = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: failures.id },
    });
    expect(failed.attemptCount).toBe(5);
    expect(failed.consumedAt).not.toBeNull();

    const race = await seedChallenge();
    const results = await Promise.all([
      verify(race.id, race.attemptToken, validCode),
      verify(race.id, race.attemptToken, "ZZZZZZZZ"),
    ]);
    expect(results.filter((result) => result === userId)).toHaveLength(1);
    const raced = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: race.id },
    });
    expect(raced.consumedAt).not.toBeNull();
  });

  it("checks expiry after waiting to acquire the challenge lock", async () => {
    const challenge = await seedChallenge();
    let announceLock!: () => void;
    const lockAcquired = new Promise<void>((resolve) => {
      announceLock = resolve;
    });
    const blocker = prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT id FROM login_challenges WHERE id = ${challenge.id}::uuid FOR UPDATE`;
      await transaction.$executeRaw`UPDATE login_challenges SET expires_at = ${new Date(Date.now() + 150)} WHERE id = ${challenge.id}::uuid`;
      announceLock();
      return new Promise<void>((resolve) => setTimeout(resolve, 300));
    });
    await lockAcquired;
    const pending = verify(
      challenge.id,
      challenge.attemptToken,
      validCode,
      () => new Date(),
    );
    await blocker;
    expect(await pending).toBeNull();
    expect(
      await prisma.loginChallenge.findUniqueOrThrow({
        where: { id: challenge.id },
      }),
    ).toMatchObject({ consumedAt: null, attemptCount: 0 });
  });

  it("rolls back code consumption with the caller's session transaction", async () => {
    const challenge = await seedChallenge();
    await expect(
      prisma.$transaction(async (transaction) => {
        expect(
          await verifyAndConsumeLoginChallenge(
            transaction,
            challenge.id,
            challenge.attemptToken,
            validCode,
            key,
            new Date(),
          ),
        ).toBe(userId);
        throw new Error("synthetic session creation failure");
      }),
    ).rejects.toThrow("synthetic session creation failure");
    expect(
      await prisma.loginChallenge.findUniqueOrThrow({
        where: { id: challenge.id },
      }),
    ).toMatchObject({ consumedAt: null, attemptCount: 0 });
    expect(await verify(challenge.id, challenge.attemptToken, validCode)).toBe(
      userId,
    );
  });
});
