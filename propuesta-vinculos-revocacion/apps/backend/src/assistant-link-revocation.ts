import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import { guardedRegistrationTransaction } from "./registration-guard.js";
import { authenticateAccessToken } from "./session-tokens.js";

type Scope = { ownerId: string; assistantId: string; calendarId: string; linkId: string; linkRevision: number; occurredAt: Date };
export type LinkRevocationEffects = {
  returnPendingAssignments: (tx: Prisma.TransactionClient, scope: Scope) => Promise<void>;
  cancelLinkRequests: (tx: Prisma.TransactionClient, scope: Scope) => Promise<void>;
  // Required even if currently no other reminder producer is configured.
  cancelLinkReminders: (tx: Prisma.TransactionClient, scope: Scope) => Promise<void>;
};
type Dependencies = {
  prisma: PrismaClient;
  journal?: ExperimentalJournalOptions;
  clock: () => Date;
  isWriteProtected: (tx: Prisma.TransactionClient) => Promise<boolean>;
  effects?: LinkRevocationEffects;
};
const requestSchema = z.strictObject({ linkId: z.uuid(), revision: z.int32().positive() });
class Rollback extends Error { constructor(readonly status: "unauthorized" | "write-unavailable") { super(status); } }

/** Caller authenticates as the original owner; no owner ID comes from input. */
export async function revokeAssistantLink(deps: Dependencies, token: unknown, input: unknown) {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid" } as const;
  if (!deps.effects) return { status: "write-unavailable" } as const;
  const effects = deps.effects;
  try {
    return await guardedRegistrationTransaction(deps.prisma, deps.journal, async (tx) => {
      const session = await authenticateAccessToken(tx, token, deps.clock);
      if (!session) return { status: "unauthorized" } as const;
      if (!(await deps.isWriteProtected(tx))) return { status: "write-unavailable" } as const;
      const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM calendars WHERE owner_id = ${session.userId}::uuid FOR UPDATE`;
      if (!calendar) return { status: "not-found" } as const;
      const [link] = await tx.$queryRaw<Array<{ id: string; assistant_id: string; revision: number; status: string }>>`
        SELECT id, assistant_id, revision, status FROM owner_assistant_links
        WHERE id = ${parsed.data.linkId}::uuid AND owner_id = ${session.userId}::uuid FOR UPDATE`;
      if (!link || link.status !== "ACTIVE") return { status: "not-found" } as const;
      if (link.revision !== parsed.data.revision) return { status: "stale-revision" } as const;
      const [identity] = await tx.$queryRaw<Array<{ local_part: string; domain_ascii: string }>>`
        SELECT local_part, domain_ascii FROM user_credentials
        WHERE user_id = ${link.assistant_id}::uuid AND verified_at IS NOT NULL FOR SHARE`;
      if (!identity) return { status: "write-unavailable" } as const;
      if (!(await authenticateAccessToken(tx, token, deps.clock))) return { status: "unauthorized" } as const;
      const occurredAt = deps.clock();
      if (!Number.isFinite(occurredAt.getTime())) throw new TypeError("Valid server clock required");
      const scope: Scope = { ownerId: session.userId, assistantId: link.assistant_id, calendarId: calendar.id,
        linkId: link.id, linkRevision: link.revision, occurredAt };
      // All participants operate in this same transaction; failure must escape.
      await effects.returnPendingAssignments(tx, scope);
      await effects.cancelLinkRequests(tx, scope);
      await effects.cancelLinkReminders(tx, scope);
      await tx.$executeRaw`UPDATE assistant_invitations SET revoked_at = ${occurredAt}
        WHERE owner_id = ${session.userId}::uuid AND local_part = ${identity.local_part}
          AND domain_ascii = ${identity.domain_ascii} AND consumed_at IS NULL AND revoked_at IS NULL`;
      const changed = await tx.$executeRaw`UPDATE owner_assistant_links
        SET status = 'REVOKED', revision = revision + 1
        WHERE id = ${link.id}::uuid AND status = 'ACTIVE' AND revision = ${link.revision}`;
      if (changed !== 1) throw new Error("Link changed during revocation");
      await tx.$executeRaw`INSERT INTO assistant_link_revocations (id, link_id, actor_id, previous_revision, occurred_at)
        VALUES (${randomUUID()}::uuid, ${link.id}::uuid, ${session.userId}::uuid, ${link.revision}, ${occurredAt})`;
      if (!(await deps.isWriteProtected(tx))) throw new Rollback("write-unavailable");
      if (!(await authenticateAccessToken(tx, token, deps.clock))) throw new Rollback("unauthorized");
      return { status: "revoked" } as const;
    });
  } catch (error) {
    if (error instanceof Rollback) return { status: error.status } as const;
    throw error;
  }
}

export async function listOwnedAssistantLinks(deps: Dependencies, token: unknown) {
  return guardedRegistrationTransaction(deps.prisma, deps.journal, async (tx) => {
    const session = await authenticateAccessToken(tx, token, deps.clock);
    if (!session) return null;
    const links = await tx.$queryRaw<Array<{ id: string; revision: number; email: string }>>`
      SELECT l.id, l.revision, c.local_part || '@' || c.domain_ascii AS email
      FROM owner_assistant_links l JOIN user_credentials c ON c.user_id = l.assistant_id
      WHERE l.owner_id = ${session.userId}::uuid AND l.status = 'ACTIVE' AND c.verified_at IS NOT NULL
      ORDER BY l.id FOR SHARE OF l, c`;
    if (!(await authenticateAccessToken(tx, token, deps.clock))) return null;
    return links;
  });
}
