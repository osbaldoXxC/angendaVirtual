import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { revokeAllUserSessions } from "../src/session-revocation.js";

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
const userIds = [randomUUID(), randomUUID()];
const sessionIds = [randomUUID(), randomUUID(), randomUUID()];

beforeAll(async () =>
  prisma.user.createMany({ data: userIds.map((id) => ({ id })) }),
);
beforeEach(async () =>
  prisma.authSession.deleteMany({ where: { id: { in: sessionIds } } }),
);
afterAll(async () => {
  await prisma.authSession.deleteMany({ where: { id: { in: sessionIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

async function createSession(id: string, userId: string, now: Date) {
  return prisma.authSession.create({
    data: {
      id,
      userId,
      refreshFamilyId: randomUUID(),
      accessTokenDigest: "a".repeat(64),
      accessIssuedAt: now,
      accessExpiresAt: new Date(now.getTime() + 5 * 60_000),
      createdAt: now,
      lastActivityAt: now,
      expiresAt: new Date(now.getTime() + 24 * 60 * 60_000),
    },
  });
}

describe("PostgreSQL account session revocation", () => {
  it("revokes all and only the target account's sessions", async () => {
    const now = new Date();
    await createSession(sessionIds[0]!, userIds[0]!, now);
    await createSession(sessionIds[1]!, userIds[0]!, now);
    await createSession(sessionIds[2]!, userIds[1]!, now);
    expect(
      await prisma.$transaction((tx) =>
        revokeAllUserSessions(tx, "invalid", now),
      ),
    ).toBe(0);
    expect(
      await prisma.$transaction((tx) =>
        revokeAllUserSessions(tx, randomUUID(), now),
      ),
    ).toBe(0);
    expect(
      await prisma.$transaction((tx) =>
        revokeAllUserSessions(tx, userIds[0]!, now),
      ),
    ).toBe(2);
    const sessions = await prisma.authSession.findMany({
      where: { id: { in: sessionIds } },
      orderBy: { id: "asc" },
    });
    expect(sessions.filter(({ userId }) => userId === userIds[0])).toHaveLength(
      2,
    );
    expect(
      sessions
        .filter(({ userId }) => userId === userIds[0])
        .every(({ revokedAt }) => revokedAt?.getTime() === now.getTime()),
    ).toBe(true);
    expect(
      sessions.find(({ userId }) => userId === userIds[1])?.revokedAt,
    ).toBeNull();
    expect(
      await prisma.$transaction((tx) =>
        revokeAllUserSessions(tx, userIds[0]!, now),
      ),
    ).toBe(0);
  });

  it("rolls back revocation with the caller transaction", async () => {
    const now = new Date();
    await createSession(sessionIds[0]!, userIds[0]!, now);
    await expect(
      prisma.$transaction(async (tx) => {
        await revokeAllUserSessions(tx, userIds[0]!, now);
        throw new Error("synthetic rollback");
      }),
    ).rejects.toThrow("synthetic rollback");
    expect(
      (await prisma.authSession.findUnique({ where: { id: sessionIds[0] } }))
        ?.revokedAt,
    ).toBeNull();
    expect(
      await prisma.$transaction((tx) =>
        revokeAllUserSessions(tx, userIds[0]!, now),
      ),
    ).toBe(1);
  });
});
