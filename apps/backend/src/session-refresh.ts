import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { digestRefreshToken, generateRefreshToken } from "./refresh-token.js";
import { digestOpaqueToken, generateOpaqueToken } from "./opaque-token.js";
import {
  assertExperimentalJournalGuard,
  withExperimentalJournalGuard,
  type ExperimentalJournalOptions,
} from "./durable-experimental-closure.js";
import {
  containSession,
  reconcileSessionContainment,
} from "./session-containment.js";

const ACCESS_LIFETIME_MS = 15 * 60_000;

export type RotatedTokens = {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
};

/** Rotates tokens; replay revokes the family. Live callers must pass a clock
 * callback; a fixed Date is retained for deterministic fixtures only. */
async function rotateInTransaction(
  transaction: Prisma.TransactionClient,
  presentedRefreshToken: unknown,
  clock: Date | (() => Date),
  permitReplayContainment: boolean,
  isWriteProtected?: (tx: Prisma.TransactionClient) => Promise<boolean>,
): Promise<RotatedTokens | { replaySessionId: string } | null> {
  assertExperimentalJournalGuard(transaction);
  if (typeof presentedRefreshToken !== "string") return null;
  let digest: string;
  try {
    digest = digestRefreshToken(presentedRefreshToken);
  } catch {
    return null;
  }

  const [refresh] = await transaction.$queryRaw<
    Array<{
      id: string;
      session_id: string;
      consumed_at: Date | null;
    }>
  >`
    SELECT id, session_id, consumed_at
    FROM refresh_tokens WHERE digest = ${digest} FOR UPDATE
  `;
  if (refresh === undefined) return null;

  const [session] = await transaction.$queryRaw<
    Array<{
      id: string;
      user_id: string;
      expires_at: Date;
      revoked_at: Date | null;
      containment_action: string | null;
    }>
  >`
    SELECT id, user_id, expires_at, revoked_at, containment_action
    FROM auth_sessions WHERE id = ${refresh.session_id}::uuid FOR UPDATE
  `;
  const now = typeof clock === "function" ? clock() : clock;
  if (
    session === undefined ||
    session.revoked_at !== null ||
    session.containment_action !== null ||
    session.expires_at.getTime() <= now.getTime()
  ) {
    return null;
  }
  if (refresh.consumed_at !== null) {
    if (!permitReplayContainment) {
      throw new Error("Replay must be contained by the transaction owner");
    }
    await containSession(transaction, session.id, "REFRESH_REPLAY", now, null);
    return { replaySessionId: session.id };
  }

  if (permitReplayContainment && !(await isWriteProtected?.(transaction)))
    throw new Error("Session protection unavailable");

  const nextRefreshToken = generateRefreshToken();
  const nextAccessToken = generateOpaqueToken();
  const accessExpiresAt = new Date(
    Math.min(now.getTime() + ACCESS_LIFETIME_MS, session.expires_at.getTime()),
  );
  const updated = await transaction.authSession.updateMany({
    where: { id: session.id, revokedAt: null, expiresAt: { gt: now } },
    data: {
      accessTokenDigest: digestOpaqueToken(nextAccessToken),
      accessIssuedAt: now,
      accessExpiresAt,
    },
  });
  if (updated.count !== 1) return null;
  await transaction.refreshToken.update({
    where: { id: refresh.id },
    data: { consumedAt: now },
  });
  await transaction.refreshToken.create({
    data: {
      id: randomUUID(),
      sessionId: session.id,
      digest: digestRefreshToken(nextRefreshToken),
      createdAt: now,
    },
  });
  if (permitReplayContainment && !(await isWriteProtected?.(transaction)))
    throw new Error("Session protection unavailable");
  return {
    sessionId: session.id,
    accessToken: nextAccessToken,
    refreshToken: nextRefreshToken,
  };
}

/** Owns the commit that contains replay before attempting audit reconciliation. */
export async function rotateSessionTokens(
  prisma: PrismaClient,
  presentedRefreshToken: unknown,
  clock: Date | (() => Date),
  journal?: ExperimentalJournalOptions,
  isWriteProtected?: (tx: Prisma.TransactionClient) => Promise<boolean>,
): Promise<RotatedTokens | null> {
  if (!journal || journal.prisma !== prisma)
    throw new Error("Session protection unavailable");
  const guarded = await withExperimentalJournalGuard({
    ...journal,
    prisma,
    work: (tx) =>
      rotateInTransaction(
        tx,
        presentedRefreshToken,
        clock,
        true,
        isWriteProtected,
      ),
  });
  if (guarded.status !== "ok")
    throw new Error("Session protection unavailable");
  const result = guarded.value;
  if (result && "replaySessionId" in result) {
    await reconcileSessionContainment(prisma, result.replaySessionId, journal);
    return null;
  }
  return result;
}

/** HTTP caller has already locked and checked replay; never silently handles it. */
export async function rotateUnconsumedSessionTokens(
  tx: Prisma.TransactionClient,
  token: unknown,
  clock: Date | (() => Date),
): Promise<RotatedTokens | null> {
  const result = await rotateInTransaction(tx, token, clock, false);
  if (result && "replaySessionId" in result)
    throw new Error("Unexpected replay");
  return result;
}
