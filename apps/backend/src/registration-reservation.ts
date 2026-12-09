import type { Prisma } from "@prisma/client";
import { assertExperimentalJournalGuard } from "./durable-experimental-closure.js";
import type { NormalizedEmailIdentity } from "./email-identity.js";

type LockedReservation = {
  id: string;
  code_digest: string;
  attempt_count: number;
  expires_at: Date;
  code_expires_at: Date;
  consumed_at: Date | null;
};

/** Internal transaction primitive; does not verify a code or grant identity.
 * The caller must supply an already parsed/normalized identity and live clock. */
export async function lockLiveRegistrationReservation(
  transaction: Prisma.TransactionClient,
  identity: NormalizedEmailIdentity,
  clock: () => Date,
): Promise<LockedReservation | null> {
  assertExperimentalJournalGuard(transaction);
  const [reservation] = await transaction.$queryRaw<LockedReservation[]>`
    SELECT id, code_digest, attempt_count, expires_at, code_expires_at, consumed_at
    FROM registration_reservations
    WHERE local_part = ${identity.localPart} AND domain_ascii = ${identity.domainAscii}
    FOR UPDATE
  `;
  if (!reservation) return null;
  const now = clock().getTime();
  if (!Number.isFinite(now)) throw new TypeError("Valid server clock required");
  if (
    reservation.consumed_at !== null ||
    reservation.attempt_count >= 5 ||
    now >= reservation.expires_at.getTime() ||
    now >= reservation.code_expires_at.getTime()
  )
    return null;
  return reservation;
}
