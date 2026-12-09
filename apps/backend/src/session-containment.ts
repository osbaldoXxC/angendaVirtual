import type { Prisma, PrismaClient } from "@prisma/client";
import {
  assertExperimentalJournalGuard,
  type ExperimentalJournalOptions,
} from "./durable-experimental-closure.js";
import { guardedRegistrationTransaction } from "./registration-guard.js";
import {
  recordSessionSecurityEvent,
  type SessionAuditActor,
} from "./session-security-audit.js";

type ContainmentAction = "LOGOUT" | "REMOTE_REVOKE" | "REFRESH_REPLAY";

/** Caller must hold the target session row lock and have authorized the action. */
export async function containSession(
  tx: Prisma.TransactionClient,
  sessionId: string,
  action: ContainmentAction,
  now: Date,
  actor: SessionAuditActor | null,
): Promise<void> {
  assertExperimentalJournalGuard(tx);
  await tx.$executeRaw`
    UPDATE auth_sessions SET containment_action = ${action}, containment_at = ${now},
      containment_actor_user_id = ${actor?.userId ?? null}::uuid,
      containment_actor_session_id = ${actor?.sessionId ?? null}::uuid
    WHERE id = ${sessionId}::uuid AND containment_action IS NULL AND revoked_at IS NULL
  `;
}

/** Retryable under the journal guard; revocation, audit and consumption commit together. */
export async function reconcileSessionContainment(
  prisma: PrismaClient,
  sessionId: string,
  journal?: ExperimentalJournalOptions,
): Promise<void> {
  await guardedRegistrationTransaction(prisma, journal, async (tx) => {
    const [session] = await tx.$queryRaw<
      Array<{
        user_id: string;
        containment_action: ContainmentAction | null;
        containment_at: Date | null;
        containment_actor_user_id: string | null;
        containment_actor_session_id: string | null;
      }>
    >`
      SELECT user_id, containment_action, containment_at, containment_actor_user_id, containment_actor_session_id
      FROM auth_sessions WHERE id = ${sessionId}::uuid FOR UPDATE
    `;
    if (!session?.containment_action || !session.containment_at) return;
    await tx.$executeRaw`UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, ${session.containment_at}) WHERE id = ${sessionId}::uuid`;
    await recordSessionSecurityEvent(tx, {
      ownerId: session.user_id,
      sessionId,
      action: session.containment_action,
      occurredAt: session.containment_at,
      actor: session.containment_actor_user_id
        ? {
            userId: session.containment_actor_user_id,
            sessionId: session.containment_actor_session_id,
          }
        : null,
    });
    await tx.$executeRaw`UPDATE auth_sessions SET containment_action = NULL, containment_at = NULL, containment_actor_user_id = NULL, containment_actor_session_id = NULL WHERE id = ${sessionId}::uuid`;
  });
}

/** Bounded retry entry point for an operational worker; each item commits separately. */
export async function reconcilePendingSessionContainments(
  prisma: PrismaClient,
  limit: number,
  journal?: ExperimentalJournalOptions,
): Promise<{ selected: number; processed: number; failed: number }> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError("Containment batch size must be between 1 and 100");
  }
  const sessions = await guardedRegistrationTransaction(prisma, journal, (tx) =>
    tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM auth_sessions WHERE containment_action IS NOT NULL
    ORDER BY containment_at, id LIMIT ${limit}
  `,
  );
  let processed = 0;
  let failed = 0;
  for (const { id } of sessions) {
    try {
      await reconcileSessionContainment(prisma, id, journal);
      processed += 1;
    } catch {
      // The transaction rolls back and leaves the durable intention retryable.
      failed += 1;
    }
  }
  return { selected: sessions.length, processed, failed };
}
