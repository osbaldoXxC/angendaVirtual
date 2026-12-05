import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { digestRecoveryCode, generateRecoveryCode } from "./recovery-codes.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RECOVERY_CODE_COUNT = 10;

/**
 * Replaces the complete set in the caller's transaction. The caller must only
 * invoke rotation after purpose-bound reauthentication; initial enrollment may
 * invoke it inside the verified registration transaction. Codes are returned
 * once and must be delivered securely without logging or storing their text.
 */
export async function replaceRecoveryCodeSet(
  transaction: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<string[] | null> {
  if (!UUID_PATTERN.test(userId)) return null;
  const users = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
  `;
  if (users.length !== 1) return null;

  await transaction.recoveryCode.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  });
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
  return codes;
}

/** Consumes one code for its account; it does not authenticate or issue a session. */
export async function consumeRecoveryCode(
  transaction: Prisma.TransactionClient,
  userId: string,
  code: unknown,
  now: Date,
): Promise<boolean> {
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
      user_id: string;
      consumed_at: Date | null;
      revoked_at: Date | null;
    }>
  >`
    SELECT id, user_id, consumed_at, revoked_at
    FROM recovery_codes WHERE digest = ${digest} FOR UPDATE
  `;
  const recoveryCode = rows[0];
  if (
    recoveryCode === undefined ||
    recoveryCode.user_id !== userId ||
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
