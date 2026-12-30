import { randomUUID } from "node:crypto";
import { z } from "zod";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const scope = z.strictObject({ actorId: uuid, sessionId: uuid, ownerId: uuid });
const operation = z.strictObject({
  // Opaque server-produced representation of one operation, including its
  // target, payload and applicable object revision. Never log this value.
  representation: z.string().min(1),
  version: z.string().min(1),
});
const confirmation = z.strictObject({
  proposalId: uuid,
  confirmed: z.literal(true),
  operation,
});

export type NluProposal = Readonly<{
  id: string;
  actorId: string;
  sessionId: string;
  ownerId: string;
  issuedAt: number;
  expiresAt: number;
  operation: Readonly<z.infer<typeof operation>>;
}>;

/** Create only from a server-validated, unambiguous single operation and an
 * authenticated scope. The caller must keep the resulting record trusted. */
export function prepareNluProposal(
  authenticatedScope: unknown,
  singleOperation: unknown,
  now: Date,
): NluProposal | null {
  const parsedScope = scope.safeParse(authenticatedScope);
  const parsedOperation = operation.safeParse(singleOperation);
  const issuedAt = now.getTime();
  if (
    !parsedScope.success ||
    !parsedOperation.success ||
    !Number.isSafeInteger(issuedAt)
  )
    return null;
  return Object.freeze({
    id: randomUUID(),
    ...parsedScope.data,
    issuedAt,
    expiresAt: issuedAt + 300_000,
    operation: Object.freeze(parsedOperation.data),
  });
}

/** A match is only a preliminary check, never permission to mutate. The scope
 * must come from fresh server authentication, and proposal must be a trusted
 * server record. Atomic consumption, current authorization, object revision,
 * idempotency, RPO and any separate APPROVAL OTP remain the backend service's
 * responsibility. This isolated preparation intentionally dispatches nothing. */
export function matchesNluConfirmation(
  proposal: NluProposal,
  authenticatedScope: unknown,
  explicitConfirmation: unknown,
  now: Date,
): boolean {
  const parsedScope = scope.safeParse(authenticatedScope);
  const parsedConfirmation = confirmation.safeParse(explicitConfirmation);
  const time = now.getTime();
  if (
    !parsedScope.success ||
    !parsedConfirmation.success ||
    !Number.isSafeInteger(time)
  )
    return false;
  if (
    time < proposal.issuedAt ||
    time >= proposal.expiresAt ||
    proposal.expiresAt !== proposal.issuedAt + 300_000
  )
    return false;
  const actor = parsedScope.data;
  const confirmed = parsedConfirmation.data;
  return (
    actor.actorId === proposal.actorId &&
    actor.sessionId === proposal.sessionId &&
    actor.ownerId === proposal.ownerId &&
    confirmed.proposalId === proposal.id &&
    confirmed.operation.version === proposal.operation.version &&
    confirmed.operation.representation === proposal.operation.representation
  );
}

/** Implementations must serialize lockProposal for a proposal until transaction
 * completion, and roll back every write if the callback throws. This contract
 * does not select a storage technology or authorize an operation. */
export interface NluProposalTransaction {
  lockProposal(
    id: string,
  ): Promise<{ proposal: NluProposal; consumed: boolean } | null>;
  authenticate(): Promise<unknown>;
  markConsumed(id: string): Promise<void>;
  /** Backend domain validation must lock all relevant state until completion,
   * recheck session, actor, owner/link, object revision, RPO, expiry and all
   * operation-specific gates, including separate APPROVAL OTP. */
  revalidate(proposal: NluProposal): Promise<boolean>;
  /** Apply only the stored operation, rechecking expiry at execution and any
   * other time-dependent gates within this same transaction. */
  apply(proposal: NluProposal): Promise<"applied" | "rejected">;
}

export interface NluProposalTransactions {
  transaction<T>(work: (tx: NluProposalTransaction) => Promise<T>): Promise<T>;
}

class RejectedProposal extends Error {}

/** Requires a real serializing transactional adapter before integration. The
 * confirmation is copied before any await to avoid a mutable request changing
 * while the lock is acquired. Rejection always rolls back all writes. */
export async function consumeConfirmedNluProposal(
  transactions: NluProposalTransactions,
  input: unknown,
  clock: () => Date,
): Promise<"applied" | "rejected"> {
  const parsed = confirmation.safeParse(input);
  if (!parsed.success) return "rejected";
  try {
    return await transactions.transaction(async (tx) => {
      const record = await tx.lockProposal(parsed.data.proposalId);
      if (!record || record.consumed) throw new RejectedProposal();
      const actor = await tx.authenticate();
      if (!matchesNluConfirmation(record.proposal, actor, parsed.data, clock()))
        throw new RejectedProposal();
      if (!(await tx.revalidate(record.proposal))) throw new RejectedProposal();
      if (!matchesNluConfirmation(record.proposal, actor, parsed.data, clock()))
        throw new RejectedProposal();
      await tx.markConsumed(record.proposal.id);
      if ((await tx.apply(record.proposal)) !== "applied")
        throw new RejectedProposal();
      return "applied" as const;
    });
  } catch (error) {
    if (error instanceof RejectedProposal) return "rejected";
    throw error;
  }
}
