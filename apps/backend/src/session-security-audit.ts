import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";

export type SessionAuditActor = {
  userId: string;
  sessionId: string | null;
};

type SessionAuditAction =
  | "ISSUED"
  | "REPLACED"
  | "LOGOUT"
  | "REMOTE_REVOKE"
  | "REFRESH_REPLAY"
  | "ACCOUNT_REVOCATION";

/** Persists only metadata in the same transaction as the session change. */
export async function recordSessionSecurityEvent(
  transaction: Prisma.TransactionClient,
  event: {
    ownerId: string;
    sessionId: string;
    actor: SessionAuditActor | null;
    action: SessionAuditAction;
    occurredAt: Date;
  },
) {
  await transaction.$executeRaw`
    INSERT INTO session_security_audit
      (id, owner_id, session_id, actor_user_id, actor_session_id, action, occurred_at)
    VALUES
      (${randomUUID()}::uuid, ${event.ownerId}::uuid, ${event.sessionId}::uuid,
       ${event.actor?.userId ?? null}::uuid, ${event.actor?.sessionId ?? null}::uuid,
       ${event.action}, ${event.occurredAt})
  `;
}
