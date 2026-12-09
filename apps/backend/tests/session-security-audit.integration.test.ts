import { createIntegratedJournalFixture } from "./fixtures/integrated-journal.js";
import { withExperimentalJournalGuard } from "../src/durable-experimental-closure.js";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  issueAuthenticatedSession,
  revokeOwnedSession,
  authenticateAccessToken,
  listOwnedActiveSessions,
} from "../src/session-tokens.js";
import {
  rotateSessionTokens,
  rotateUnconsumedSessionTokens,
} from "../src/session-refresh.js";
import { reconcilePendingSessionContainments } from "../src/session-containment.js";
import { revokeAllUserSessions } from "../src/session-revocation.js";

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
const users: string[] = [];

afterAll(async () => {
  await prisma.refreshToken.deleteMany({
    where: { session: { userId: { in: users } } },
  });
  await prisma.authSession.deleteMany({ where: { userId: { in: users } } });
  for (const userId of users) {
    await prisma.$executeRaw`DELETE FROM session_security_audit WHERE owner_id = ${userId}::uuid`;
  }
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await teardown();
});

async function user() {
  const id = randomUUID();
  users.push(id);
  await prisma.user.create({ data: { id } });
  return id;
}

async function issue(
  userId: string,
  now: Date,
  selectedSessionId: string | null = null,
) {
  return guarded((tx) =>
    issueAuthenticatedSession(tx, userId, selectedSessionId, now, {
      userId,
      sessionId: null,
    }),
  );
}

async function events(ownerId: string) {
  return prisma.$queryRaw<
    Array<{
      session_id: string;
      actor_user_id: string | null;
      actor_session_id: string | null;
      action: string;
      occurred_at: Date;
    }>
  >`
    SELECT session_id, actor_user_id, actor_session_id, action, occurred_at
    FROM session_security_audit WHERE owner_id = ${ownerId}::uuid
    ORDER BY occurred_at, action, session_id
  `;
}

describe("session security audit", () => {
  it("records issuance and replacement without exposing credentials", async () => {
    const ownerId = await user();
    const now = new Date();
    const issued = [];
    for (let i = 0; i < 5; i += 1) {
      const result = await issue(ownerId, now);
      if (result.status !== "issued") throw new Error("Synthetic issue failed");
      issued.push(result);
    }
    const replacement = await issue(ownerId, now, issued[0]!.sessionId);
    expect(replacement.status).toBe("issued");
    const audit = await events(ownerId);
    expect(audit.filter(({ action }) => action === "ISSUED")).toHaveLength(6);
    expect(audit.filter(({ action }) => action === "REPLACED")).toEqual([
      {
        session_id: issued[0]!.sessionId,
        actor_user_id: ownerId,
        actor_session_id: null,
        action: "REPLACED",
        occurred_at: now,
      },
    ]);
    expect(JSON.stringify(audit)).not.toContain(issued[0]!.accessToken);
    expect(JSON.stringify(audit)).not.toContain(issued[0]!.refreshToken);
    expect(
      await prisma.authSession.count({
        where: { userId: ownerId, revokedAt: null },
      }),
    ).toBe(5);
  });

  it("rolls back the revocation and its audit together on failure", async () => {
    const ownerId = await user();
    const now = new Date();
    const first = await issue(ownerId, now);
    const second = await issue(ownerId, now);
    if (first.status !== "issued" || second.status !== "issued")
      throw new Error("Synthetic issue failed");
    await expect(
      guarded(async (tx) => {
        expect(
          await revokeOwnedSession(tx, ownerId, second.sessionId, now, {
            userId: ownerId,
            sessionId: first.sessionId,
          }),
        ).toBe(true);
        throw new Error("Synthetic rollback");
      }),
    ).rejects.toThrow("Synthetic rollback");
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: second.sessionId },
        })
      ).revokedAt,
    ).toBeNull();
    expect(
      (await events(ownerId)).filter(
        ({ action }) => action === "REMOTE_REVOKE",
      ),
    ).toHaveLength(0);
    await guarded((tx) =>
      revokeOwnedSession(tx, ownerId, second.sessionId, now, {
        userId: ownerId,
        sessionId: first.sessionId,
      }),
    );
    expect(
      (await events(ownerId)).filter(
        ({ action }) => action === "REMOTE_REVOKE",
      ),
    ).toEqual([
      {
        session_id: second.sessionId,
        actor_user_id: ownerId,
        actor_session_id: first.sessionId,
        action: "REMOTE_REVOKE",
        occurred_at: now,
      },
    ]);
  });

  it("rolls back issuance and revocation when audit insertion fails", async () => {
    const ownerId = await user();
    const now = new Date();
    await prisma.$executeRaw`
      CREATE FUNCTION session_audit_test_failure() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF current_setting('agenda_test.fail_session_audit', true) = 'on' THEN
          RAISE EXCEPTION 'synthetic audit failure';
        END IF;
        RETURN NEW;
      END
      $$
    `;
    await prisma.$executeRaw`
      CREATE TRIGGER session_audit_test_failure
      BEFORE INSERT ON session_security_audit
      FOR EACH ROW EXECUTE FUNCTION session_audit_test_failure()
    `;
    try {
      await expect(
        guarded(async (tx) => {
          await tx.$queryRaw`SELECT set_config('agenda_test.fail_session_audit', 'on', true)`;
          return issueAuthenticatedSession(tx, ownerId, null, now, {
            userId: ownerId,
            sessionId: null,
          });
        }),
      ).rejects.toThrow();
      expect(
        await prisma.authSession.count({ where: { userId: ownerId } }),
      ).toBe(0);
      expect(await events(ownerId)).toEqual([]);

      const session = await issue(ownerId, now);
      if (session.status !== "issued")
        throw new Error("Synthetic issue failed");
      await expect(
        guarded(async (tx) => {
          await tx.$queryRaw`SELECT set_config('agenda_test.fail_session_audit', 'on', true)`;
          return revokeOwnedSession(tx, ownerId, session.sessionId, now, {
            userId: ownerId,
            sessionId: session.sessionId,
          });
        }),
      ).rejects.toThrow();
      expect(
        (
          await prisma.authSession.findUniqueOrThrow({
            where: { id: session.sessionId },
          })
        ).revokedAt,
      ).toBeNull();
      expect((await events(ownerId)).map(({ action }) => action)).toEqual([
        "ISSUED",
      ]);
    } finally {
      await prisma.$executeRaw`DROP TRIGGER session_audit_test_failure ON session_security_audit`;
      await prisma.$executeRaw`DROP FUNCTION session_audit_test_failure()`;
    }
  });

  it("keeps direct replay contained after audit failure and reconciles once", async () => {
    const ownerId = await user();
    const now = new Date();
    const first = await issue(ownerId, now);
    if (first.status !== "issued") throw new Error("Synthetic issue failed");
    const rotated = await rotateSessionTokens(
      prisma,
      first.refreshToken,
      now,
      journal(),
      async () => true,
    );
    if (!rotated) throw new Error("Synthetic rotation failed");
    await expect(
      guarded((tx) =>
        rotateUnconsumedSessionTokens(tx, first.refreshToken, now),
      ),
    ).rejects.toThrow();
    await prisma.$executeRawUnsafe(
      `ALTER TABLE session_security_audit ADD CONSTRAINT synthetic_reject_direct_replay CHECK (session_id <> '${first.sessionId}'::uuid OR action <> 'REFRESH_REPLAY') NOT VALID`,
    );
    try {
      await expect(
        rotateSessionTokens(
          prisma,
          first.refreshToken,
          now,
          journal(),
          async () => true,
        ),
      ).rejects.toThrow();
      expect(
        await guarded((tx) =>
          authenticateAccessToken(tx, rotated.accessToken, now),
        ),
      ).toBeNull();
      expect(
        await rotateSessionTokens(
          prisma,
          rotated.refreshToken,
          now,
          journal(),
          async () => true,
        ),
      ).toBeNull();
      expect(
        await guarded((tx) => listOwnedActiveSessions(tx, ownerId, now)),
      ).toEqual([]);
      const issued = await Promise.all(
        Array.from({ length: 6 }, () => issue(ownerId, now)),
      );
      expect(
        issued.filter((result) => result.status === "issued"),
      ).toHaveLength(5);
      expect(
        issued.filter((result) => result.status === "selection-required"),
      ).toHaveLength(1);
      expect(
        (
          await prisma.authSession.findUniqueOrThrow({
            where: { id: first.sessionId },
          })
        ).containmentAction,
      ).toBe("REFRESH_REPLAY");
      expect(
        (await reconcilePendingSessionContainments(prisma, 100)).failed,
      ).toBeGreaterThanOrEqual(1);
    } finally {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE session_security_audit DROP CONSTRAINT synthetic_reject_direct_replay`,
      );
    }
    await Promise.all([
      reconcilePendingSessionContainments(prisma, 100),
      reconcilePendingSessionContainments(prisma, 100),
    ]);
    expect(
      (await events(ownerId)).filter(
        ({ action }) => action === "REFRESH_REPLAY",
      ),
    ).toHaveLength(1);
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: first.sessionId },
        })
      ).revokedAt,
    ).not.toBeNull();
  });

  it("continues the bounded batch when one pending audit repeatedly fails", async () => {
    const ownerId = await user();
    const now = new Date();
    const first = await issue(ownerId, now);
    const second = await issue(ownerId, now);
    if (first.status !== "issued" || second.status !== "issued")
      throw new Error("Synthetic issue failed");
    const early = new Date("2000-01-01T00:00:00.000Z");
    await prisma.authSession.update({
      where: { id: first.sessionId },
      data: { containmentAction: "LOGOUT", containmentAt: early },
    });
    await prisma.authSession.update({
      where: { id: second.sessionId },
      data: {
        containmentAction: "LOGOUT",
        containmentAt: new Date(early.getTime() + 1),
      },
    });
    await prisma.$executeRawUnsafe(
      `ALTER TABLE session_security_audit ADD CONSTRAINT synthetic_reject_batch CHECK (session_id <> '${first.sessionId}'::uuid OR action <> 'LOGOUT') NOT VALID`,
    );
    try {
      expect(await reconcilePendingSessionContainments(prisma, 2)).toEqual({
        selected: 2,
        processed: 1,
        failed: 1,
      });
      expect(await reconcilePendingSessionContainments(prisma, 1)).toEqual({
        selected: 1,
        processed: 0,
        failed: 1,
      });
      const pending = await prisma.authSession.findUniqueOrThrow({
        where: { id: first.sessionId },
      });
      expect(pending.containmentAction).toBe("LOGOUT");
      expect(pending.revokedAt).toBeNull();
      const completed = await prisma.authSession.findUniqueOrThrow({
        where: { id: second.sessionId },
      });
      expect(completed.containmentAction).toBeNull();
      expect(completed.revokedAt).toEqual(new Date(early.getTime() + 1));
      expect(
        (await events(ownerId)).filter(({ action }) => action === "LOGOUT"),
      ).toHaveLength(1);
    } finally {
      await prisma.$executeRaw`ALTER TABLE session_security_audit DROP CONSTRAINT synthetic_reject_batch`;
    }
    expect(await reconcilePendingSessionContainments(prisma, 1)).toEqual({
      selected: 1,
      processed: 1,
      failed: 0,
    });
    expect(
      (await events(ownerId)).filter(({ action }) => action === "LOGOUT"),
    ).toHaveLength(2);
  });

  it("records replay without attributing an unauthenticated actor", async () => {
    const ownerId = await user();
    const now = new Date();
    const session = await issue(ownerId, now);
    if (session.status !== "issued") throw new Error("Synthetic issue failed");
    expect(
      await rotateSessionTokens(
        prisma,
        session.refreshToken,
        now,
        journal(),
        async () => true,
      ),
    ).not.toBeNull();
    expect(
      await rotateSessionTokens(
        prisma,
        session.refreshToken,
        now,
        journal(),
        async () => true,
      ),
    ).toBeNull();
    expect(
      (await events(ownerId)).filter(
        ({ action }) => action === "REFRESH_REPLAY",
      ),
    ).toEqual([
      {
        session_id: session.sessionId,
        actor_user_id: null,
        actor_session_id: null,
        action: "REFRESH_REPLAY",
        occurred_at: now,
      },
    ]);
  });

  it("records only sessions actually revoked for the requested account", async () => {
    const ownerId = await user();
    const otherId = await user();
    const now = new Date();
    const first = await issue(ownerId, now);
    const second = await issue(ownerId, now);
    const other = await issue(otherId, now);
    if (
      first.status !== "issued" ||
      second.status !== "issued" ||
      other.status !== "issued"
    )
      throw new Error("Synthetic issue failed");
    expect(await guarded((tx) => revokeAllUserSessions(tx, ownerId, now))).toBe(
      2,
    );
    expect(
      (await events(ownerId))
        .filter(({ action }) => action === "ACCOUNT_REVOCATION")
        .map(({ session_id }) => session_id)
        .sort(),
    ).toEqual([first.sessionId, second.sessionId].sort());
    expect(
      (await events(otherId)).some(
        ({ action }) => action === "ACCOUNT_REVOCATION",
      ),
    ).toBe(false);
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: other.sessionId },
        })
      ).revokedAt,
    ).toBeNull();
  });
});
