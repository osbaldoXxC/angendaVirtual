import { guardedRegistrationTransaction } from "./registration-guard.js";
import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { NormalizedEmailIdentity } from "./email-identity.js";
import {
  digestRegistrationCode,
  generateRegistrationCode,
} from "./registration-code.js";

/** Internal result: code must only reach the authorized mail delivery path. */
export type RegistrationReserveResult =
  | { status: "reserved" }
  | { status: "created"; challengeId: string; code: string };

/** Reserves a challenge without creating credentials, users or sending mail. */
export async function reserveRegistrationIdentity(
  prisma: PrismaClient,
  identity: NormalizedEmailIdentity,
  hmacKey: Uint8Array,
  clock: () => Date,
  journal?: ExperimentalJournalOptions,
): Promise<RegistrationReserveResult> {
  return guardedRegistrationTransaction(prisma, journal, async (tx) => {
    const [existing] = await tx.$queryRaw<
      Array<{ id: string; expires_at: Date }>
    >`
      SELECT id, expires_at FROM registration_reservations
      WHERE local_part = ${identity.localPart} AND domain_ascii = ${identity.domainAscii}
      FOR UPDATE
    `;
    // Recheck after acquiring the challenge lock: a concurrent verifier may
    // have created the credential while register waited for this reservation.
    if (
      await tx.userCredential.findUnique({
        where: { localPart_domainAscii: identity },
        select: { userId: true },
      })
    )
      return { status: "reserved" };
    const now = clock();
    const expiresAt = new Date(now.getTime() + 86400000);
    if (
      !Number.isFinite(now.getTime()) ||
      !Number.isFinite(expiresAt.getTime())
    )
      throw new TypeError("Valid server clock required");
    if (existing && existing.expires_at.getTime() > now.getTime())
      return { status: "reserved" };
    if (existing)
      await tx.registrationReservation.delete({ where: { id: existing.id } });
    const challengeId = randomUUID();
    const code = generateRegistrationCode();
    const digest = digestRegistrationCode(challengeId, code, hmacKey);
    const inserted = await tx.$queryRaw<Array<{ id: string }>>`
      INSERT INTO registration_reservations
        (id, local_part, domain_ascii, code_digest, created_at, expires_at, code_expires_at)
      VALUES (${challengeId}::uuid, ${identity.localPart}, ${identity.domainAscii},
        ${digest}, ${now}, ${expiresAt}, ${expiresAt})
      ON CONFLICT (local_part, domain_ascii) DO NOTHING RETURNING id
    `;
    return inserted.length === 1
      ? { status: "created", challengeId, code }
      : { status: "reserved" };
  });
}
