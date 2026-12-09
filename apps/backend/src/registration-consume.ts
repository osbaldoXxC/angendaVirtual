import type { Prisma } from "@prisma/client";
import { assertExperimentalJournalGuard } from "./durable-experimental-closure.js";
import type { NormalizedEmailIdentity } from "./email-identity.js";
import { verifyRegistrationCode } from "./registration-code.js";
import { lockLiveRegistrationReservation } from "./registration-reservation.js";

/** Internal primitive for canonical codes only, not a raw HTTP parser.
 * Caller must complete any approved credential creation in the same transaction.
 * Consuming a challenge does not create or activate an account/password/session. */
export async function verifyAndConsumeRegistrationCode(
  transaction: Prisma.TransactionClient,
  identity: NormalizedEmailIdentity,
  canonicalCode: string,
  key: Uint8Array,
  clock: () => Date,
): Promise<boolean> {
  assertExperimentalJournalGuard(transaction);
  if (!/^[A-Z2-9]{8}$/.test(canonicalCode))
    throw new TypeError("Canonical registration code required");
  let verifiedAt = new Date(NaN);
  const reservation = await lockLiveRegistrationReservation(
    transaction,
    identity,
    () => {
      verifiedAt = clock();
      return verifiedAt;
    },
  );
  if (!reservation) return false;
  const matches = verifyRegistrationCode(
    reservation.id,
    canonicalCode,
    reservation.code_digest,
    key,
  );
  await transaction.registrationReservation.update({
    where: { id: reservation.id },
    data: matches
      ? { consumedAt: verifiedAt }
      : { attemptCount: { increment: 1 } },
  });
  return matches;
}
