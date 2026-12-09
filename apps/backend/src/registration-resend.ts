import { guardedRegistrationTransaction } from "./registration-guard.js";
import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { NormalizedEmailIdentity } from "./email-identity.js";
import {
  digestRegistrationCode,
  generateRegistrationCode,
} from "./registration-code.js";

export type RegistrationResendResult =
  | { status: "denied" }
  | {
      status: "reserved";
      eventId: string;
      challengeId: string;
      code: string;
      codeExpiresAt: Date;
    };

/** Internal result contains a secret: never serialize it through HTTP. */
export async function reserveRegistrationResend(
  prisma: PrismaClient,
  identity: NormalizedEmailIdentity,
  key: Uint8Array,
  clock: () => Date,
  journal?: ExperimentalJournalOptions,
): Promise<RegistrationResendResult> {
  return guardedRegistrationTransaction(prisma, journal, async (tx) => {
    await tx.$executeRaw`INSERT INTO registration_resend_quotas (local_part, domain_ascii)
      VALUES (${identity.localPart}, ${identity.domainAscii}) ON CONFLICT DO NOTHING`;
    await tx.$queryRaw`SELECT local_part FROM registration_resend_quotas
      WHERE local_part = ${identity.localPart} AND domain_ascii = ${identity.domainAscii} FOR UPDATE`;
    const [challenge] = await tx.$queryRaw<
      Array<{
        id: string;
        created_at: Date;
        expires_at: Date;
        consumed_at: Date | null;
        attempt_count: number;
        code_digest: string;
      }>
    >`SELECT id, created_at, expires_at, consumed_at, attempt_count, code_digest
      FROM registration_reservations WHERE local_part = ${identity.localPart}
      AND domain_ascii = ${identity.domainAscii} FOR UPDATE`;
    const now = clock();
    if (!Number.isFinite(now.getTime()))
      throw new TypeError("Valid server clock required");
    if (
      !challenge ||
      challenge.consumed_at !== null ||
      challenge.attempt_count >= 5 ||
      now.getTime() >= challenge.expires_at.getTime()
    )
      return { status: "denied" };
    const previous = await tx.registrationResendEvent.findFirst({
      where: identity,
      orderBy: { reservedAt: "desc" },
    });
    const last = Math.max(
      challenge.created_at.getTime(),
      previous?.reservedAt.getTime() ?? -Infinity,
    );
    if (now.getTime() - last < 120000) return { status: "denied" };
    const count = await tx.registrationResendEvent.count({
      where: {
        ...identity,
        reservedAt: { gt: new Date(now.getTime() - 1800000), lte: now },
      },
    });
    if (count >= 3) return { status: "denied" };
    let code = "",
      digest = challenge.code_digest;
    for (
      let tries = 0;
      digest === challenge.code_digest && tries < 8;
      tries++
    ) {
      code = generateRegistrationCode();
      digest = digestRegistrationCode(challenge.id, code, key);
    }
    if (digest === challenge.code_digest)
      throw new Error("Could not rotate registration code");
    const codeExpiresAt = new Date(
      Math.min(now.getTime() + 600000, challenge.expires_at.getTime()),
    );
    await tx.registrationReservation.update({
      where: { id: challenge.id },
      data: { codeDigest: digest, codeExpiresAt },
    });
    const eventId = randomUUID();
    await tx.registrationResendEvent.create({
      data: {
        id: eventId,
        ...identity,
        reservedAt: now,
        challengeId: challenge.id,
        codeDigest: digest,
      },
    });
    return {
      status: "reserved",
      eventId,
      challengeId: challenge.id,
      code,
      codeExpiresAt,
    };
  });
}
