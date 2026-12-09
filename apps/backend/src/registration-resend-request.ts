import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import type { PrismaClient } from "@prisma/client";
import type { NormalizedEmailIdentity } from "./email-identity.js";
import { reserveRegistrationResend } from "./registration-resend.js";
import { dispatchRegistrationResend } from "./registration-email-dispatch.js";

export type RegistrationVerificationMail = {
  identity: NormalizedEmailIdentity;
  code: string;
  expiresAt: Date;
  idempotencyKey: string;
};

/** Domain boundary for an already validated identity. Return no account state;
 * the durable claim prevents another attempt of the same event if acceptance is uncertain.
 * The supplied provider owns transport only; no real provider is configured here. */
export async function requestRegistrationResend(
  prisma: PrismaClient,
  identity: NormalizedEmailIdentity,
  key: Uint8Array,
  provider: (mail: RegistrationVerificationMail) => Promise<"accepted">,
  clock: () => Date,
  journal?: ExperimentalJournalOptions,
): Promise<void> {
  const slot = await reserveRegistrationResend(
    prisma,
    identity,
    key,
    clock,
    journal,
  );
  if (slot.status !== "reserved") return;
  await dispatchRegistrationResend(
    prisma,
    slot.eventId,
    (idempotencyKey) =>
      provider({
        identity,
        code: slot.code,
        expiresAt: slot.codeExpiresAt,
        idempotencyKey,
      }),
    clock,
    journal,
  );
}
