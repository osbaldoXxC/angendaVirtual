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
