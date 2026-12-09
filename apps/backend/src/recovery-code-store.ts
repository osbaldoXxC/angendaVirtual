import {
  assertExperimentalJournalGuard,
  withExperimentalJournalGuard,
  type ExperimentalJournalOptions,
} from "./durable-experimental-closure.js";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { digestOpaqueToken } from "./opaque-token.js";
import { digestRecoveryCode, generateRecoveryCode } from "./recovery-codes.js";
import { authenticateAccessToken } from "./session-tokens.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RECOVERY_CODE_COUNT = 10;

/** Issues the initial set once for a full LOGIN session. Deliver it securely. */
export async function issueInitialRecoveryCodeSet(
  prisma: PrismaClient,
  accessToken: unknown,
  clock: () => Date,
  journal?: ExperimentalJournalOptions,
): Promise<string[] | null> {
  const result = await initializeRecoveryCodeSet(
    prisma,
    accessToken,
    clock,
    journal,
  );
  return result.status === "issued" ? result.codes : null;
}

type RecoveryInitializationResult =
  | { status: "unauthorized" }
  | { status: "already-initialized" }
  | { status: "issued"; codes: string[] };

/** Classifies issuance under the same account and session locks as the write. */
export async function initializeRecoveryCodeSet(
  prisma: PrismaClient,
  accessToken: unknown,
  clock: () => Date,
  journal?: ExperimentalJournalOptions,
): Promise<RecoveryInitializationResult> {
  const result = await withRecoveryCodeOwner<RecoveryInitializationResult>(
    prisma,
    accessToken,
    clock,
    journal,
    async (transaction, userId, now) => {
      if (await hasRecoveryCodeHistory(transaction, userId)) {
        return { status: "already-initialized" };
      }

      const codes = await persistRecoveryCodeSet(transaction, userId, now);
      return { status: "issued", codes };
    },
  );
  return result ?? { status: "unauthorized" };
}

/** Returns only whether the signed-in account has ever received recovery codes. */
export async function getRecoveryCodeInitializationStatus(
  prisma: PrismaClient,
  accessToken: unknown,
  clock: () => Date,
  journal?: ExperimentalJournalOptions,
): Promise<boolean | null> {
  return withRecoveryCodeOwner(
    prisma,
    accessToken,
    clock,
    journal,
    hasRecoveryCodeHistory,
  );
}

async function withRecoveryCodeOwner<Result>(
  prisma: PrismaClient,
  accessToken: unknown,
  clock: () => Date,
  journal: ExperimentalJournalOptions | undefined,
  operation: (
    transaction: Prisma.TransactionClient,
    userId: string,
    checkedAt: Date,
  ) => Promise<Result>,
): Promise<Result | null> {
  if (!journal || journal.prisma !== prisma)
    throw new Error("Journal authority unavailable");
  if (typeof accessToken !== "string") return null;
  let digest: string;
  try {
    digest = digestOpaqueToken(accessToken);
  } catch {
    return null;
  }

  // The unlocked lookup only chooses which account to lock first.
  const [candidate, duplicate] = await prisma.authSession.findMany({
    where: { accessTokenDigest: digest },
    select: { id: true, userId: true },
    take: 2,
  });
  if (candidate === undefined || duplicate !== undefined) return null;

  const guarded = await withExperimentalJournalGuard({
    ...journal,
    work: async (transaction) => {
      const { id: sessionId, userId } = candidate;
      if (!(await lockRecoveryCodeOwner(transaction, userId))) return null;

      let checkedAt: Date | undefined;
      const readClock = () => (checkedAt ??= clock());
      const session = await authenticateAccessToken(
        transaction,
        accessToken,
        readClock,
      );
      if (session?.userId !== userId || session.sessionId !== sessionId) {
        return null;
      }

      return operation(transaction, userId, readClock());
    },
  });
  if (guarded.status !== "ok") throw new Error("Journal authority unavailable");
  return guarded.value;
}

async function hasRecoveryCodeHistory(
  transaction: Prisma.TransactionClient,
  userId: string,
): Promise<boolean> {
  const { recoveryInitialIssuedAt } = await transaction.user.findUniqueOrThrow({
    where: { id: userId },
    select: { recoveryInitialIssuedAt: true },
  });
  if (recoveryInitialIssuedAt !== null) return true;

  const historicalCode = await transaction.recoveryCode.findFirst({
    where: { userId },
    select: { id: true },
  });
  return historicalCode !== null;
}

/**
 * Replaces the complete set in the caller's transaction. The caller must only
 * invoke rotation after purpose-bound reauthentication. Codes are returned
 * once and must be delivered securely without logging or storing their text.
 */
export async function replaceRecoveryCodeSet(
  transaction: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<string[] | null> {
  assertExperimentalJournalGuard(transaction);
  if (!UUID_PATTERN.test(userId)) return null;
  if (!(await lockRecoveryCodeOwner(transaction, userId))) return null;

  await transaction.recoveryCode.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  });
  return persistRecoveryCodeSet(transaction, userId, now);
}

async function lockRecoveryCodeOwner(
  transaction: Prisma.TransactionClient,
  userId: string,
): Promise<boolean> {
  const users = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
  `;
  return users.length === 1;
}

async function persistRecoveryCodeSet(
  transaction: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<string[]> {
  const codes = Array.from(
    { length: RECOVERY_CODE_COUNT },
    generateRecoveryCode,
  );
  await transaction.recoveryCode.createMany({
    data: codes.map((code) => ({
      id: randomUUID(),
      userId,
      digest: digestRecoveryCode(code),
      createdAt: now,
    })),
  });
  await transaction.user.updateMany({
    where: { id: userId, recoveryInitialIssuedAt: null },
    data: { recoveryInitialIssuedAt: now },
  });
  return codes;
}

/** Consumes one code for its account; it does not authenticate or issue a session. */
export async function consumeRecoveryCode(
  transaction: Prisma.TransactionClient,
  userId: string,
  code: unknown,
  now: Date,
): Promise<boolean> {
  assertExperimentalJournalGuard(transaction);
  if (!UUID_PATTERN.test(userId) || typeof code !== "string") return false;
  let digest: string;
  try {
    digest = digestRecoveryCode(code);
  } catch {
    return false;
  }
  const rows = await transaction.$queryRaw<
    Array<{
      id: string;
      consumed_at: Date | null;
      revoked_at: Date | null;
    }>
  >`
    SELECT id, consumed_at, revoked_at
    FROM recovery_codes
    WHERE user_id = ${userId}::uuid AND digest = ${digest}
    FOR UPDATE
  `;
  const recoveryCode = rows[0];
  if (
    recoveryCode === undefined ||
    recoveryCode.consumed_at !== null ||
    recoveryCode.revoked_at !== null
  ) {
    return false;
  }
  const updated = await transaction.recoveryCode.updateMany({
    where: { id: recoveryCode.id, userId, consumedAt: null, revokedAt: null },
    data: { consumedAt: now },
  });
  return updated.count === 1;
}
