import type { Prisma } from "@prisma/client";
import { verifyLoginCode } from "./login-code.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_ATTEMPTS = 5;

type LockedChallenge = {
  user_id: string;
  code_digest: string;
  attempt_count: number;
  expires_at: Date;
  consumed_at: Date | null;
};

/**
 * Verifies and consumes a LOGIN challenge within the caller's transaction.
 * The caller must create the authenticated session in this same transaction.
 */
export async function verifyAndConsumeLoginChallenge(
  transaction: Prisma.TransactionClient,
  challengeId: string,
  code: unknown,
  key: Uint8Array,
  now: Date | (() => Date),
): Promise<string | null> {
  if (!UUID_PATTERN.test(challengeId)) return null;

  const [challenge] = await transaction.$queryRaw<LockedChallenge[]>`
    SELECT user_id, code_digest, attempt_count, expires_at, consumed_at
    FROM login_challenges
    WHERE id = ${challengeId}::uuid
    FOR UPDATE
  `;
  const verifiedAt = typeof now === "function" ? now() : now;
  if (
    challenge === undefined ||
    challenge.consumed_at !== null ||
    challenge.attempt_count >= MAX_ATTEMPTS ||
    challenge.expires_at.getTime() <= verifiedAt.getTime()
  ) {
    return null;
  }

  const matches =
    typeof code === "string" &&
    verifyLoginCode(challengeId, code, challenge.code_digest, key);
  if (matches) {
    const consumed = await transaction.$queryRaw<Array<{ user_id: string }>>`
      UPDATE login_challenges
      SET consumed_at = ${verifiedAt}
      WHERE id = ${challengeId}::uuid
        AND consumed_at IS NULL
        AND attempt_count = ${challenge.attempt_count}
        AND expires_at > ${verifiedAt}
      RETURNING user_id
    `;
    return consumed[0]?.user_id ?? null;
  }

  await transaction.$executeRaw`
    UPDATE login_challenges
    SET attempt_count = attempt_count + 1,
        consumed_at = CASE
          WHEN attempt_count + 1 >= ${MAX_ATTEMPTS} THEN ${verifiedAt}
          ELSE consumed_at
        END
    WHERE id = ${challengeId}::uuid
      AND consumed_at IS NULL
      AND attempt_count = ${challenge.attempt_count}
      AND expires_at > ${verifiedAt}
  `;
  return null;
}
