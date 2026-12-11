import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import { guardedRegistrationTransaction } from "./registration-guard.js";
import { digestOpaqueToken } from "./opaque-token.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { InvitationRollback } from "./assistant-invitation-rollback.js";

type Dependencies = {
  prisma: PrismaClient;
  journal?: ExperimentalJournalOptions;
  clock: () => Date;
  isWriteProtected: (tx: Prisma.TransactionClient) => Promise<boolean>;
};

/** Consumes an invitation only for its authenticated, verified recipient.
 * All errors about the invitation intentionally have the same result. */
export async function acceptAssistantInvitation(
  dependencies: Dependencies,
  accessToken: unknown,
  invitationToken: unknown,
): Promise<{ status: "accepted" | "invalid" | "expired" | "unauthorized" | "write-unavailable" }> {
  if (typeof invitationToken !== "string") return { status: "invalid" };
  let digest: string;
  try {
    digest = digestOpaqueToken(invitationToken);
  } catch {
    return { status: "invalid" };
  }
  const { prisma, journal, clock, isWriteProtected } = dependencies;
  try {
  return await guardedRegistrationTransaction(prisma, journal, async (tx) => {
    const session = await authenticateAccessToken(tx, accessToken, clock);
    if (!session) return { status: "unauthorized" };
    if (!(await isWriteProtected(tx))) return { status: "write-unavailable" };
    const [invitation] = await tx.$queryRaw<Array<{
      id: string; owner_id: string; local_part: string; domain_ascii: string;
      expires_at: Date; consumed_at: Date | null; revoked_at: Date | null;
    }>>`
      SELECT id, owner_id, local_part, domain_ascii, expires_at, consumed_at, revoked_at
      FROM assistant_invitations WHERE token_digest = ${digest} FOR UPDATE
    `;
    if (!invitation || invitation.consumed_at || invitation.revoked_at ||
        invitation.owner_id === session.userId) return { status: "invalid" };
    const [recipient] = await tx.$queryRaw<Array<{ user_id: string }>>`
      SELECT user_id FROM user_credentials
      WHERE user_id = ${session.userId}::uuid AND local_part = ${invitation.local_part}
        AND domain_ascii = ${invitation.domain_ascii} AND verified_at IS NOT NULL
      FOR SHARE
    `;
    if (!recipient) return { status: "invalid" };
    // Serialize concurrent invitations for the same relationship, including the
    // absent-row case. The unique constraint remains the final invariant.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${invitation.owner_id + ":" + session.userId}, 0))`;
    const [link] = await tx.$queryRaw<Array<{ id: string; status: string; revision: number }>>`
      SELECT id, status, revision FROM owner_assistant_links
      WHERE owner_id = ${invitation.owner_id}::uuid AND assistant_id = ${session.userId}::uuid
      FOR UPDATE
    `;
    // Without an invitation epoch, an old invitation cannot safely reactivate a link.
    if (link?.status === "REVOKED") return { status: "invalid" };
    if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" };
    const now = clock();
    if (!Number.isFinite(now.getTime())) throw new TypeError("Valid server clock required");
    if (now >= invitation.expires_at) return { status: "expired" };
    const linkId = link?.id ?? randomUUID();
    const linkRevision = link?.revision ?? 1;
    if (!link) {
      await tx.$executeRaw`INSERT INTO owner_assistant_links (id, owner_id, assistant_id, status, revision)
        VALUES (${linkId}::uuid, ${invitation.owner_id}::uuid, ${session.userId}::uuid, 'ACTIVE', 1)`;
    }
    await tx.$executeRaw`UPDATE assistant_invitations SET consumed_at = ${now} WHERE id = ${invitation.id}::uuid`;
    await tx.$executeRaw`INSERT INTO assistant_link_audit (id, link_id, actor_id, link_revision, action, occurred_at)
      VALUES (${randomUUID()}::uuid, ${linkId}::uuid, ${session.userId}::uuid, ${linkRevision},
        ${"ACCEPTED"}, ${now})`;
    if (!(await isWriteProtected(tx))) throw new InvitationRollback("write-unavailable");
    if (!(await authenticateAccessToken(tx, accessToken, clock))) throw new InvitationRollback("unauthorized");
    const committedAt = clock();
    if (!Number.isFinite(committedAt.getTime())) throw new TypeError("Valid server clock required");
    if (committedAt >= invitation.expires_at) throw new InvitationExpiredRollback();
    return { status: "accepted" };
  });
  } catch (error) {
    if (error instanceof InvitationRollback) return { status: error.status };
    if (error instanceof InvitationExpiredRollback) return { status: "expired" };
    throw error;
  }
}

class InvitationExpiredRollback extends Error {}
