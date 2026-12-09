import { createIntegratedJournalFixture } from "./fixtures/integrated-journal.js";
import { withExperimentalJournalGuard } from "../src/durable-experimental-closure.js";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateOpaqueToken } from "../src/opaque-token.js";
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

async function issue(userId: string) {
  const result = await guarded((transaction) =>
    issueAuthenticatedSession(transaction, userId, null, new Date()),
  );
  if (result.status === "issued") sessionIds.push(result.sessionId);
  return result;
}

async function authenticate(token: unknown, now = new Date()) {
  return guarded((transaction) =>
    authenticateAccessToken(transaction, token, now),
  );
}

describe("session validation and ownership", () => {
  it("rejects malformed or unknown users, tokens and session identifiers", async () => {
    expect(
      await guarded((transaction) =>
        issueAuthenticatedSession(transaction, "not-a-uuid", null, new Date()),
      ),
    ).toMatchObject({ status: "unknown-user" });
    expect(await issue(randomUUID())).toMatchObject({ status: "unknown-user" });
    expect(await authenticate(null)).toBeNull();
    expect(await authenticate("malformed-token")).toBeNull();
    expect(await authenticate(generateOpaqueToken())).toBeNull();
    expect(
      await guarded((transaction) =>
        listOwnedActiveSessions(transaction, "bad-user", new Date()),
      ),
    ).toEqual([]);
    expect(
      await guarded((transaction) =>
        revokeOwnedSession(transaction, "bad-user", "bad-session", new Date()),
      ),
    ).toBe(false);
  });

  it("requires replacement only at capacity and never revokes a foreign session", async () => {
    const userId = await createUser();
    const first = await issue(userId);
    expect(first.status).toBe("issued");
    if (first.status !== "issued") return;
    expect(
      await guarded((transaction) =>
        issueAuthenticatedSession(
          transaction,
          userId,
          first.sessionId,
          new Date(),
        ),
      ),
    ).toMatchObject({ status: "invalid-selection" });

    for (let index = 0; index < 4; index += 1) {
      expect((await issue(userId)).status).toBe("issued");
    }
    expect(
      await guarded((transaction) =>
        issueAuthenticatedSession(
          transaction,
          userId,
          "not-a-uuid",
          new Date(),
        ),
      ),
    ).toMatchObject({ status: "invalid-selection" });

    const otherUser = await createUser();
    const foreign = await issue(otherUser);
    expect(foreign.status).toBe("issued");
    if (foreign.status !== "issued") return;
    expect(
      await guarded((transaction) =>
        issueAuthenticatedSession(
          transaction,
          userId,
          foreign.sessionId,
          new Date(),
        ),
      ),
    ).toMatchObject({ status: "invalid-selection" });
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: foreign.sessionId },
        })
      ).revokedAt,
    ).toBeNull();
  });

  it("revokes only a session owned by the authenticated user", async () => {
    const userId = await createUser();
    const otherUser = await createUser();
    const owned = await issue(userId);
    const foreign = await issue(otherUser);
    expect(owned.status).toBe("issued");
    expect(foreign.status).toBe("issued");
    if (owned.status !== "issued" || foreign.status !== "issued") return;

    expect(
      await guarded((transaction) =>
        revokeOwnedSession(transaction, userId, foreign.sessionId, new Date()),
      ),
    ).toBe(false);
    expect(await authenticate(owned.accessToken)).not.toBeNull();
    expect(
      await guarded((transaction) =>
        revokeOwnedSession(transaction, userId, owned.sessionId, new Date()),
      ),
    ).toBe(true);
    expect(await authenticate(owned.accessToken)).toBeNull();
  });

  it("updates last activity only when an access session is valid", async () => {
    const userId = await createUser();
    const owned = await issue(userId);
    expect(owned.status).toBe("issued");
    if (owned.status !== "issued") return;
    const nextActivity = new Date(Date.now() + 30_000);
    expect(await authenticate(owned.accessToken, nextActivity)).toMatchObject({
      userId,
      sessionId: owned.sessionId,
    });
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: owned.sessionId },
        })
      ).lastActivityAt,
    ).toEqual(nextActivity);

    await authenticate("invalid", new Date(nextActivity.getTime() + 30_000));
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: owned.sessionId },
        })
      ).lastActivityAt,
    ).toEqual(nextActivity);
  });
});
