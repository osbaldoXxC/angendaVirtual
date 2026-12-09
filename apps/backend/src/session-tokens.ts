import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { assertExperimentalJournalGuard } from "./durable-experimental-closure.js";
import { digestRefreshToken, generateRefreshToken } from "./refresh-token.js";
import { digestOpaqueToken, generateOpaqueToken } from "./opaque-token.js";
import {
  recordSessionSecurityEvent,
  type SessionAuditActor,
} from "./session-security-audit.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACCESS_LIFETIME_MS = 15 * 60_000;
const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60_000;
const MAX_ACTIVE_SESSIONS = 5;

export type SessionIssueResult =
  | {
      status: "issued";
      sessionId: string;
      accessToken: string;
      refreshToken: string;
    }
  | { status: "selection-required" }
  | { status: "invalid-selection" }
  | { status: "unknown-user" };

export type OwnedSessionSummary = {
  id: string;
  deviceLabel: string | null;
  createdAt: Date;
  lastActivityAt: Date;
  expiresAt: Date;
};

/** Creates a full session only after successful LOGIN, in the caller's transaction. */
export async function issueAuthenticatedSession(
  transaction: Prisma.TransactionClient,
  userId: string,
  selectedSessionId: string | null,
  clock: Date | (() => Date),
  actor: SessionAuditActor | null = null,
): Promise<SessionIssueResult> {
  assertExperimentalJournalGuard(transaction);
  if (!UUID_PATTERN.test(userId)) return { status: "unknown-user" };
  const users = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
  `;
  if (users.length === 0) return { status: "unknown-user" };

  if (selectedSessionId !== null) {
    if (!UUID_PATTERN.test(selectedSessionId)) {
      return { status: "invalid-selection" };
    }
    const selected = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM auth_sessions
      WHERE id = ${selectedSessionId}::uuid AND user_id = ${userId}::uuid
      FOR UPDATE
    `;
    if (selected.length !== 1) return { status: "invalid-selection" };
  }

  const now = typeof clock === "function" ? clock() : clock;
  const [active] = await transaction.$queryRaw<Array<{ count: number }>>`
    SELECT COUNT(*)::int AS count
    FROM auth_sessions
    WHERE user_id = ${userId}::uuid
      AND revoked_at IS NULL
      AND containment_action IS NULL
      AND expires_at > ${now}
  `;
  const activeCount = active?.count ?? 0;
  if (activeCount > MAX_ACTIVE_SESSIONS) {
    return { status: "invalid-selection" };
  }
  if (activeCount === MAX_ACTIVE_SESSIONS) {
    if (selectedSessionId === null) return { status: "selection-required" };
    const revoked = await transaction.$queryRaw<Array<{ id: string }>>`
      UPDATE auth_sessions
      SET revoked_at = ${now}
      WHERE id = ${selectedSessionId}::uuid
        AND user_id = ${userId}::uuid
        AND revoked_at IS NULL
        AND containment_action IS NULL
        AND expires_at > ${now}
      RETURNING id
    `;
    if (revoked.length !== 1) return { status: "invalid-selection" };
    await recordSessionSecurityEvent(transaction, {
      ownerId: userId,
      sessionId: selectedSessionId,
      actor,
      action: "REPLACED",
      occurredAt: now,
    });
  } else if (selectedSessionId !== null) {
    return { status: "invalid-selection" };
  }

  const sessionId = randomUUID();
  const refreshFamilyId = randomUUID();
  const accessToken = generateOpaqueToken();
  const refreshToken = generateRefreshToken();
  const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
  const accessExpiresAt = new Date(
    Math.min(now.getTime() + ACCESS_LIFETIME_MS, expiresAt.getTime()),
  );

  await transaction.authSession.create({
    data: {
      id: sessionId,
      userId,
      refreshFamilyId,
      accessTokenDigest: digestOpaqueToken(accessToken),
      accessIssuedAt: now,
      accessExpiresAt,
      createdAt: now,
      lastActivityAt: now,
      expiresAt,
    },
  });
  await transaction.refreshToken.create({
    data: {
      id: randomUUID(),
      sessionId,
      digest: digestRefreshToken(refreshToken),
      createdAt: now,
    },
  });
  await recordSessionSecurityEvent(transaction, {
    ownerId: userId,
    sessionId,
    actor,
    action: "ISSUED",
    occurredAt: now,
  });
  return { status: "issued", sessionId, accessToken, refreshToken };
}

/** Lists only non-secret metadata for sessions owned by the authenticated user. */
export async function listOwnedActiveSessions(
  transaction: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<OwnedSessionSummary[]> {
  assertExperimentalJournalGuard(transaction);
  if (!UUID_PATTERN.test(userId)) return [];
  return transaction.authSession.findMany({
    where: {
      userId,
      revokedAt: null,
      containmentAction: null,
      expiresAt: { gt: now },
    },
    select: {
      id: true,
      deviceLabel: true,
      createdAt: true,
      lastActivityAt: true,
      expiresAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
}

/** Revalidates in PostgreSQL; pass a clock callback for live, post-lock time.
 * A fixed Date is retained for deterministic callers and fixtures only. */
export async function authenticateAccessToken(
  transaction: Prisma.TransactionClient,
  token: unknown,
  clock: Date | (() => Date),
): Promise<{ userId: string; sessionId: string } | null> {
  assertExperimentalJournalGuard(transaction);
  if (typeof token !== "string") return null;
  let digest: string;
  try {
    digest = digestOpaqueToken(token);
  } catch {
    return null;
  }
  // Read time only after any wait for the session's current state has ended.
  const locked = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM auth_sessions
    WHERE access_token_digest = ${digest} FOR UPDATE
  `;
  if (locked.length === 0) return null;
  const now = typeof clock === "function" ? clock() : clock;
  const [session] = await transaction.$queryRaw<
    Array<{ user_id: string; id: string }>
  >`
    UPDATE auth_sessions
    SET last_activity_at = ${now}
    WHERE access_token_digest = ${digest}
      AND access_expires_at > ${now}
      AND expires_at > ${now}
      AND revoked_at IS NULL
      AND containment_action IS NULL
    RETURNING user_id, id
  `;
  return session ? { userId: session.user_id, sessionId: session.id } : null;
}

/** Revokes only a session belonging to the authenticated user. */
export async function revokeOwnedSession(
  transaction: Prisma.TransactionClient,
  userId: string,
  sessionId: string,
  now: Date,
  actor: SessionAuditActor | null = null,
): Promise<boolean> {
  assertExperimentalJournalGuard(transaction);
  if (!UUID_PATTERN.test(userId) || !UUID_PATTERN.test(sessionId)) return false;
  const result = await transaction.authSession.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: now },
  });
  if (result.count !== 1) return false;
  await recordSessionSecurityEvent(transaction, {
    ownerId: userId,
    sessionId,
    actor,
    action: "REMOTE_REVOKE",
    occurredAt: now,
  });
  return true;
}
