import { guardedRegistrationTransaction } from "./registration-guard.js";
import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import type { PrismaClient } from "@prisma/client";

/** Internal provider boundary. Callback holds the message only in RAM and must
 * use the supplied event ID as its idempotency key. Acceptance is not delivery. */
export async function dispatchRegistrationResend(
  prisma: PrismaClient,
  eventId: string,
  provider: (idempotencyKey: string) => Promise<"accepted">,
  clock: () => Date = () => new Date(),
  journal?: ExperimentalJournalOptions,
): Promise<"not-attempted" | "provider-accepted" | "unconfirmed"> {
  const claimed = await guardedRegistrationTransaction(
    prisma,
    journal,
    async (tx) => {
      const [event] = await tx.$queryRaw<
        Array<{
          challenge_id: string | null;
          code_digest: string | null;
          status: string;
          local_part: string;
          domain_ascii: string;
          reserved_at: Date;
        }>
      >`SELECT challenge_id, code_digest, status, local_part, domain_ascii, reserved_at
      FROM registration_resend_events WHERE id = ${eventId}::uuid FOR UPDATE`;
      if (
        !event ||
        event.status !== "RESERVED" ||
        !event.challenge_id ||
        !event.code_digest
      )
        return false;
      const [challenge] = await tx.$queryRaw<
        Array<{
          code_digest: string;
          consumed_at: Date | null;
          attempt_count: number;
          expires_at: Date;
          code_expires_at: Date;
        }>
      >`SELECT code_digest, consumed_at, attempt_count, expires_at, code_expires_at
      FROM registration_reservations WHERE id = ${event.challenge_id}::uuid
      AND local_part = ${event.local_part} AND domain_ascii = ${event.domain_ascii} FOR UPDATE`;
      const now = clock().getTime();
      if (!Number.isFinite(now))
        throw new TypeError("Valid server clock required");
      if (
        !challenge ||
        challenge.consumed_at !== null ||
        challenge.attempt_count >= 5 ||
        now < event.reserved_at.getTime() ||
        now >= challenge.expires_at.getTime() ||
        now >= challenge.code_expires_at.getTime() ||
        challenge.code_digest !== event.code_digest
      )
        return false;
      await tx.registrationResendEvent.update({
        where: { id: eventId },
        data: { status: "SENDING" },
      });
      return true;
    },
  );
  if (!claimed) return "not-attempted";
  try {
    if ((await provider(eventId)) !== "accepted") return "unconfirmed";
    const recorded = await guardedRegistrationTransaction(
      prisma,
      journal,
      (tx) =>
        tx.registrationResendEvent.updateMany({
          where: { id: eventId, status: "SENDING" },
          data: { status: "PROVIDER_ACCEPTED" },
        }),
    );
    return recorded.count === 1 ? "provider-accepted" : "unconfirmed";
  } catch {
    // Either the provider or the database acknowledgement is uncertain.
    return "unconfirmed";
  }
}
