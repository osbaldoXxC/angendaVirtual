import type { Prisma } from "@prisma/client";
import { digestRefreshToken } from "./refresh-token.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** A refresh credential may only revoke its own session, including after the
 * access token expired. This containment path never grants or rotates tokens. */
export async function revokeSessionByRefresh(
  transaction: Prisma.TransactionClient,
  token: unknown,
  clock: () => Date,
): Promise<boolean> {
  if (typeof token !== "string") return false;
  let digest: string;
  try {
    digest = digestRefreshToken(token);
  } catch {
    return false;
  }
  // Lock order matches rotation: refresh row, then its session.
  const [refresh] = await transaction.$queryRaw<Array<{ session_id: string }>>`
    SELECT session_id FROM refresh_tokens WHERE digest = ${digest} FOR UPDATE
  `;
  if (!refresh) return false;
  const [session] = await transaction.$queryRaw<
    Array<{ id: string; revoked_at: Date | null }>
  >`
    SELECT id, revoked_at FROM auth_sessions WHERE id = ${refresh.session_id}::uuid FOR UPDATE
  `;
  if (!session) return false;
  const now = clock();
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return false;
  if (!session.revoked_at)
    await transaction.$executeRaw`
    UPDATE auth_sessions SET revoked_at = ${now} WHERE id = ${session.id}::uuid AND revoked_at IS NULL
  `;
  return true;
}

/** Revoke other sessions without RPO admission. Account lock serializes
 * concurrent session issuance so the operation has a clear boundary. */
export async function revokeOtherUserSessions(
  transaction: Prisma.TransactionClient,
  userId: string,
  currentSessionId: string,
  clock: () => Date,
): Promise<boolean> {
  if (!UUID_PATTERN.test(userId) || !UUID_PATTERN.test(currentSessionId))
    return false;
  const [user] = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
  `;
  if (!user) return false;
  await transaction.$queryRaw`
    SELECT id FROM auth_sessions WHERE user_id = ${userId}::uuid AND id <> ${currentSessionId}::uuid
      AND revoked_at IS NULL ORDER BY id FOR UPDATE
  `;
  const now = clock();
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return false;
  const [current] = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM auth_sessions WHERE id = ${currentSessionId}::uuid AND user_id = ${userId}::uuid
      AND revoked_at IS NULL AND expires_at > ${now} AND access_expires_at > ${now}
  `;
  if (!current) return false;
  await transaction.$executeRaw`
    UPDATE auth_sessions SET revoked_at = ${now} WHERE user_id = ${userId}::uuid
      AND id <> ${currentSessionId}::uuid AND revoked_at IS NULL
  `;
  return true;
}

/**
 * Revokes every session for one account inside the caller's transaction.
 * Credential changes must call this in the same transaction as their update.
 */
export async function revokeAllUserSessions(
  transaction: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<number> {
  if (!UUID_PATTERN.test(userId)) return 0;
  const users = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
  `;
  if (users.length !== 1) return 0;
  const revoked = await transaction.authSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  });
  return revoked.count;
}

/**
 * Invalidates authentication artifacts after a credential change or recovery.
 * The caller must update the credential in this same transaction, after the
 * approved purpose-specific reauthentication has been consumed. This helper
 * is not itself an authorization check or a password-change endpoint.
 */
export async function revokeCredentialAuthentication(
  transaction: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<boolean> {
  if (!UUID_PATTERN.test(userId)) return false;
  const users = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
  `;
  if (users.length !== 1) return false;

  // The account lock also serializes new LOGIN challenge issuance. Concurrent
  // completion may deadlock on its challenge-first lock order; PostgreSQL must
  // abort one transaction rather than allow an old challenge to survive.
  await transaction.loginChallenge.updateMany({
    where: { userId, consumedAt: null },
    data: { consumedAt: now },
  });
  await transaction.recoveryRegenerationChallenge.updateMany({
    where: {
      session: { userId },
      invalidatedAt: null,
      proofConsumedAt: null,
    },
    data: { invalidatedAt: now },
  });
  await transaction.authSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  });
  return true;
}
