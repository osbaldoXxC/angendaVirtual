import type { Prisma } from "@prisma/client";
import { assertExperimentalJournalGuard } from "./durable-experimental-closure.js";
import {
  recordSessionSecurityEvent,
  type SessionAuditActor,
} from "./session-security-audit.js";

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
  actor: SessionAuditActor | null = null,
): Promise<number> {
  assertExperimentalJournalGuard(transaction);
  if (!UUID_PATTERN.test(userId)) return 0;
  const users = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
  `;
  if (users.length !== 1) return 0;
  const revoked = await transaction.$queryRaw<Array<{ id: string }>>`
    UPDATE auth_sessions SET revoked_at = ${now}
    WHERE user_id = ${userId}::uuid AND revoked_at IS NULL
    RETURNING id
  `;
  for (const { id } of revoked) {
    await recordSessionSecurityEvent(transaction, {
      ownerId: userId,
      sessionId: id,
      actor,
      action: "ACCOUNT_REVOCATION",
      occurredAt: now,
    });
  }
  return revoked.length;
}
