import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { assertExperimentalJournalGuard } from "./durable-experimental-closure.js";
import { authenticateAccessToken } from "./session-tokens.js";

type Transaction = Prisma.TransactionClient;
type Scope = Readonly<{
  ownerId: string;
  assistantId: string;
  calendarId: string;
  linkId: string;
  linkRevision: number;
  occurredAt: Date;
}>;

/** Trusted server adapters, using only the supplied transaction. Each must throw
 * on an unavailable dependency or an effect it cannot apply completely. */
export type RevocationEffects = {
  cancelPendingRequests(tx: Transaction, scope: Scope): Promise<void>;
  returnPendingAssignments(tx: Transaction, scope: Scope): Promise<void>;
  recordAuditAndOutbox(tx: Transaction, scope: Scope): Promise<void>;
};

const inputSchema = z.object({ linkId: z.uuid() }).strict();

/**
 * Internal transaction participant, not a route. The caller MUST let thrown
 * errors abort the surrounding transaction and must not catch them inside it.
 * The supplied effects are trusted infrastructure, not client input. This is
 * deliberately unavailable until all three real adapters are integrated.
 */
export async function revokeOwnedLink(
  tx: Transaction,
  accessToken: unknown,
  input: unknown,
  effects: RevocationEffects | undefined,
  clock: () => Date = () => new Date(),
): Promise<"revoked" | "unavailable"> {
  assertExperimentalJournalGuard(tx);
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return "unavailable";
  if (
    !effects ||
    typeof effects.cancelPendingRequests !== "function" ||
    typeof effects.returnPendingAssignments !== "function" ||
    typeof effects.recordAuditAndOutbox !== "function"
  ) throw new Error("Revocation effects unavailable");

  const session = await authenticateAccessToken(tx, accessToken, clock);
  if (!session) return "unavailable";

  // Match manual-agenda's calendar-before-link lock order. The authenticated
  // account is the owner; no owner or assistant identity comes from payload.
  const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM calendars WHERE owner_id = ${session.userId}::uuid FOR UPDATE
  `;
  if (!calendar) return "unavailable";
  const [link] = await tx.$queryRaw<
    Array<{ assistant_id: string; revision: number }>
  >`
    SELECT assistant_id, revision FROM owner_assistant_links
    WHERE id = ${parsed.data.linkId}::uuid
      AND owner_id = ${session.userId}::uuid AND status = 'ACTIVE'
    FOR UPDATE
  `;
  if (!link) return "unavailable";

  // Authenticate again after potentially waiting on the calendar and link.
  const current = await authenticateAccessToken(tx, accessToken, clock);
  if (!current || current.userId !== session.userId || current.sessionId !== session.sessionId)
    return "unavailable";
  const occurredAt = clock();
  if (!Number.isFinite(occurredAt.getTime())) throw new Error("Invalid clock");
  const scope: Scope = {
    ownerId: session.userId,
    assistantId: link.assistant_id,
    calendarId: calendar.id,
    linkId: parsed.data.linkId,
    linkRevision: link.revision,
    occurredAt,
  };
  await effects.cancelPendingRequests(tx, scope);
  await effects.returnPendingAssignments(tx, scope);
  const changed = await tx.$executeRaw`
    UPDATE owner_assistant_links SET status = 'REVOKED', revision = revision + 1
    WHERE id = ${scope.linkId}::uuid AND owner_id = ${scope.ownerId}::uuid
      AND assistant_id = ${scope.assistantId}::uuid
      AND revision = ${scope.linkRevision} AND status = 'ACTIVE'
  `;
  if (changed !== 1) throw new Error("Link revocation conflict");
  await effects.recordAuditAndOutbox(tx, scope);
  return "revoked";
}
