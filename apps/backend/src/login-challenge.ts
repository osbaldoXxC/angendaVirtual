import { timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { assertExperimentalJournalGuard } from "./durable-experimental-closure.js";
import { verifyLoginCode } from "./login-code.js";
import { digestOpaqueToken } from "./opaque-token.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_ATTEMPTS = 5;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

type LockedChallenge = {
  user_id: string;
  code_digest: string;
  attempt_digest: string | null;
  attempt_count: number;
  expires_at: Date;
  consumed_at: Date | null;
};

/**
 * Verifies and consumes a LOGIN challenge bound to its original authentication attempt.
 * The caller must create the authenticated session in this same transaction.
 */
export async function verifyAndConsumeLoginChallenge(
  transaction: Prisma.TransactionClient,
  challengeId: string,
  attemptToken: unknown,
  code: unknown,
  key: Uint8Array,
  now: Date | (() => Date),
): Promise<string | null> {
  assertExperimentalJournalGuard(transaction);
  if (!UUID_PATTERN.test(challengeId) || typeof attemptToken !== "string")
    return null;

  let attemptDigest: string;
  try {
    attemptDigest = digestOpaqueToken(attemptToken);
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }

  const [challenge] = await transaction.$queryRaw<LockedChallenge[]>`
    SELECT user_id, code_digest, attempt_digest, attempt_count, expires_at, consumed_at
    FROM login_challenges
    WHERE id = ${challengeId}::uuid
    FOR UPDATE
  `;
  if (
    challenge === undefined ||
    challenge.attempt_digest === null ||
    !DIGEST_PATTERN.test(challenge.attempt_digest) ||
    !timingSafeEqual(
      Buffer.from(attemptDigest, "hex"),
      Buffer.from(challenge.attempt_digest, "hex"),
    )
  ) {
    return null;
  }

  const verifiedAt = typeof now === "function" ? now() : now;
  if (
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
