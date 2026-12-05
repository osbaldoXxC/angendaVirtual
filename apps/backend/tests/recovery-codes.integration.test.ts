import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  consumeRecoveryCode,
  replaceRecoveryCodeSet,
} from "../src/recovery-code-store.js";
import { digestRecoveryCode } from "../src/recovery-codes.js";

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

beforeAll(async () => prisma.user.create({ data: { id: userId } }));
beforeEach(async () => prisma.recoveryCode.deleteMany({ where: { userId } }));
afterAll(async () => {
  await prisma.recoveryCode.deleteMany({ where: { userId } });
  await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
});

describe("PostgreSQL recovery codes", () => {
  it("rejects invalid accounts and codes without authorizing another account", async () => {
    const now = new Date();
    await expect(
      prisma.$transaction((tx) => replaceRecoveryCodeSet(tx, "invalid", now)),
    ).resolves.toBeNull();
    await expect(
      prisma.$transaction((tx) =>
        replaceRecoveryCodeSet(tx, randomUUID(), now),
      ),
    ).resolves.toBeNull();
    const codes = await prisma.$transaction((tx) =>
      replaceRecoveryCodeSet(tx, userId, now),
    );
    await expect(
      prisma.$transaction((tx) =>
        consumeRecoveryCode(tx, randomUUID(), codes![0], now),
      ),
    ).resolves.toBe(false);
  });

  it("rolls back revocation when replacement fails", async () => {
    const now = new Date();
    const codes = await prisma.$transaction((tx) =>
      replaceRecoveryCodeSet(tx, userId, now),
    );
    await expect(
      prisma.$transaction(async (tx) => {
        await replaceRecoveryCodeSet(tx, userId, new Date(now.getTime() + 1));
        throw new Error("synthetic rollback");
      }),
    ).rejects.toThrow("synthetic rollback");
    const verifier = await prisma.recoveryCode.findUnique({
      where: { digest: digestRecoveryCode(codes![0]!) },
    });
    expect(verifier?.revokedAt).toBeNull();
    expect(
      await prisma.recoveryCode.count({ where: { userId, revokedAt: null } }),
    ).toBe(10);
  });

  it("stores only digests, rotates all codes atomically and consumes once", async () => {
    const now = new Date();
    const firstSet = await prisma.$transaction((tx) =>
      replaceRecoveryCodeSet(tx, userId, now),
    );
    expect(firstSet).toHaveLength(10);
    const saved = await prisma.recoveryCode.findMany({ where: { userId } });
    expect(saved.map(({ digest }) => digest)).toContain(
      digestRecoveryCode(firstSet![0]!),
    );
    expect(saved.some(({ digest }) => firstSet!.includes(digest))).toBe(false);

    const secondSet = await prisma.$transaction((tx) =>
      replaceRecoveryCodeSet(tx, userId, new Date(now.getTime() + 1)),
    );
    expect(secondSet).toHaveLength(10);
    expect(await prisma.recoveryCode.count({ where: { userId } })).toBe(20);
    expect(
      await prisma.recoveryCode.count({ where: { userId, revokedAt: null } }),
    ).toBe(10);
    expect(
      await prisma.$transaction((tx) =>
        consumeRecoveryCode(tx, userId, firstSet![1], now),
      ),
    ).toBe(false);

    const attempts = await Promise.all([
      prisma.$transaction((tx) =>
        consumeRecoveryCode(tx, userId, secondSet![0], now),
      ),
      prisma.$transaction((tx) =>
        consumeRecoveryCode(tx, userId, secondSet![0], now),
      ),
    ]);
    expect(attempts.sort()).toEqual([false, true]);
    expect(
      await prisma.$transaction((tx) =>
        consumeRecoveryCode(tx, userId, "!", now),
      ),
    ).toBe(false);
  });
});
