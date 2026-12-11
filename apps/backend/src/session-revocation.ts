import type { Prisma } from "@prisma/client";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
