import { createIntegratedJournalFixture } from "./fixtures/integrated-journal.js";
import { withExperimentalJournalGuard } from "../src/durable-experimental-closure.js";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { digestRefreshToken } from "../src/refresh-token.js";
import {
  authenticateAccessToken,
  issueAuthenticatedSession,
  listOwnedActiveSessions,
  revokeOwnedSession,
} from "../src/session-tokens.js";

const { prisma, journal, setup, teardown } = createIntegratedJournalFixture();
beforeAll(setup);

async function guarded<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  let failure: unknown;
  const result = await withExperimentalJournalGuard({
    ...journal(),
    work: async (tx) => {
      try {
        return await work(tx);
      } catch (error) {
        failure = error;
        throw error;
      }
    },
  });
  if (failure !== undefined) throw failure;
  if (result.status !== "ok") throw new Error("Journal unavailable in fixture");
  return result.value;
}
const userIds: string[] = [];
const sessionIds: string[] = [];

afterAll(async () => {
  await prisma.refreshToken.deleteMany({
    where: { sessionId: { in: sessionIds } },
  });
  await prisma.authSession.deleteMany({ where: { id: { in: sessionIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await teardown();
});

async function createUser(): Promise<string> {
  const userId = randomUUID();
  await prisma.user.create({ data: { id: userId } });
  userIds.push(userId);
  return userId;
}

async function issue(
  userId: string,
  selectedSessionId: string | null = null,
  now = new Date(),
) {
  const result = await guarded((transaction) =>
    issueAuthenticatedSession(transaction, userId, selectedSessionId, now),
  );
  if (result.status === "issued") sessionIds.push(result.sessionId);
  return result;
}

async function authenticate(token: unknown, now = new Date()) {
  return guarded((transaction) =>
    authenticateAccessToken(transaction, token, now),
  );
}

describe("authenticated session lifecycle in PostgreSQL", () => {
  it("issues opaque tokens, stores only digests, and revalidates access", async () => {
    const userId = await createUser();
    const now = new Date();
    const issued = await issue(userId, null, now);
    expect(issued.status).toBe("issued");
    if (issued.status !== "issued") return;

    expect(issued.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(issued.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const session = await prisma.authSession.findUniqueOrThrow({
      where: { id: issued.sessionId },
    });
    const refresh = await prisma.refreshToken.findFirstOrThrow({
      where: { sessionId: issued.sessionId },
    });
    expect(session.accessTokenDigest).not.toBe(issued.accessToken);
    expect(refresh.digest).toBe(digestRefreshToken(issued.refreshToken));
    expect(refresh.digest).not.toBe(issued.refreshToken);
    expect(await authenticate(issued.accessToken, now)).toEqual({
      userId,
      sessionId: issued.sessionId,
    });
    expect(
      await authenticate(issued.accessToken, new Date(now.getTime() + 900_000)),
    ).toBeNull();
    const listed = await guarded((transaction) =>
      listOwnedActiveSessions(transaction, userId, now),
    );
    expect(listed).toHaveLength(1);
    expect(listed[0]).not.toHaveProperty("accessTokenDigest");
  });

  it("serializes the five-session limit and requires a same-user replacement", async () => {
    const userId = await createUser();
    for (let index = 0; index < 4; index += 1) {
      const result = await issue(userId);
      expect(result.status).toBe("issued");
    }
    const concurrent = await Promise.all([
      issue(userId),
      issue(userId),
      issue(userId),
    ]);
    expect(
      concurrent.filter((result) => result.status === "issued"),
    ).toHaveLength(1);
    expect(
      concurrent.filter((result) => result.status === "selection-required"),
    ).toHaveLength(2);
    const sessions = await prisma.authSession.findMany({
      where: { userId, revokedAt: null },
    });
    expect(sessions).toHaveLength(5);

    const required = await issue(userId);
    expect(required.status).toBe("selection-required");
    const replacement = await issue(userId, sessions[0].id);
    expect(replacement.status).toBe("issued");
    expect(
      await prisma.authSession.count({ where: { userId, revokedAt: null } }),
    ).toBe(5);
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: sessions[0].id },
        })
      ).revokedAt,
    ).not.toBeNull();

    const otherUser = await createUser();
    const foreign = await issue(otherUser);
    expect(foreign.status).toBe("issued");
    if (foreign.status !== "issued") return;
    const foreignSessionId = foreign.sessionId;
    expect(await issue(userId, foreignSessionId)).toMatchObject({
      status: "invalid-selection",
    });
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: foreignSessionId },
        })
      ).revokedAt,
    ).toBeNull();
  });

  it("revokes only the authenticated user's selected session", async () => {
    const userId = await createUser();
    const otherUser = await createUser();
    const owned = await issue(userId);
    const foreign = await issue(otherUser);
    expect(owned.status).toBe("issued");
    expect(foreign.status).toBe("issued");
    if (owned.status !== "issued" || foreign.status !== "issued") return;

    const revoked = await guarded((transaction) =>
      revokeOwnedSession(transaction, userId, foreign.sessionId, new Date()),
    );
    expect(revoked).toBe(false);
    expect(await authenticate(owned.accessToken)).not.toBeNull();
    expect(
      await guarded((transaction) =>
        revokeOwnedSession(transaction, userId, owned.sessionId, new Date()),
      ),
    ).toBe(true);
    expect(await authenticate(owned.accessToken)).toBeNull();
  });
});
