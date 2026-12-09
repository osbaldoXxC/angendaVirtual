import { guardedRegistrationTransaction } from "./registration-guard.js";
import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { NormalizedEmailIdentity } from "./email-identity.js";
import {
  createPasswordCredential,
  PasswordCompromisedError,
} from "./password-credential.js";
import type { VerifiedSha1RangeReader } from "./pwned-passwords.js";
import { verifyAndConsumeRegistrationCode } from "./registration-consume.js";
import { lockLiveRegistrationReservation } from "./registration-reservation.js";
import { reserveRegistrationIdentity } from "./registration-reserve.js";
import {
  requestRegistrationResend,
  type RegistrationVerificationMail,
} from "./registration-resend-request.js";

class RegistrationExpiredError extends Error {}

export type RegistrationServiceDependencies = {
  prisma: PrismaClient;
  journal?: ExperimentalJournalOptions;
  parseEmail: (email: string) => NormalizedEmailIdentity;
  provider: (mail: RegistrationVerificationMail) => Promise<"accepted">;
  readVerifiedRange: VerifiedSha1RangeReader;
  hmacKey: Uint8Array;
  clock: () => Date;
};

/** No default parser, network reader, mail provider, clock, or secret. The local
 * verified corpus reader must fail closed when its integrity is unavailable.
 * This service creates credentials only; it never grants an authenticated session.
 */
export function createRegistrationService(
  deps: RegistrationServiceDependencies,
) {
  if (deps.hmacKey.byteLength < 32)
    throw new RangeError(
      "Registration HMAC key must contain at least 32 bytes",
    );
  const key = Uint8Array.from(deps.hmacKey);
  const { prisma, parseEmail, provider, clock, readVerifiedRange } = deps;
  const existingAccount = (identity: NormalizedEmailIdentity) =>
    prisma.userCredential.findUnique({
      where: { localPart_domainAscii: identity },
      select: { userId: true },
    });

  return {
    async register(input: { email: string }): Promise<void> {
      const identity = parseEmail(input.email);
      await guardedRegistrationTransaction(
        prisma,
        deps.journal,
        async () => undefined,
      );
      if (await existingAccount(identity)) return;
      const result = await reserveRegistrationIdentity(
        prisma,
        identity,
        key,
        clock,
        deps.journal,
      );
      if (result.status !== "created") return;
      const challenge = await prisma.registrationReservation.findUniqueOrThrow({
        where: { id: result.challengeId },
      });
      // Recheck admission after the reservation commits and before transport.
      await guardedRegistrationTransaction(
        prisma,
        deps.journal,
        async () => undefined,
      );
      try {
        await provider({
          identity,
          code: result.code,
          expiresAt: challenge.codeExpiresAt,
          idempotencyKey: result.challengeId,
        });
      } catch {
        // The neutral HTTP response does not establish provider acceptance.
        // The reservation prevents a duplicate initial send on retry.
      }
    },

    async resend(input: { email: string }): Promise<void> {
      const identity = parseEmail(input.email);
      await guardedRegistrationTransaction(
        prisma,
        deps.journal,
        async () => undefined,
      );
      if (await existingAccount(identity)) return;
      await requestRegistrationResend(
        prisma,
        identity,
        key,
        provider,
        clock,
        deps.journal,
      );
    },

    async verify(input: {
      email: string;
      code: string;
      password: string;
    }): Promise<boolean> {
      const identity = parseEmail(input.email);
      if (!/^[A-Z2-9]{8}$/.test(input.code)) return false;
      const verification = guardedRegistrationTransaction(
        prisma,
        deps.journal,
        async (tx) => {
          const reservation = await lockLiveRegistrationReservation(
            tx,
            identity,
            clock,
          );
          if (!reservation) return false;
          if (
            await tx.userCredential.findUnique({
              where: { localPart_domainAscii: identity },
              select: { userId: true },
            })
          )
            return false;
          const valid = await verifyAndConsumeRegistrationCode(
            tx,
            identity,
            input.code,
            key,
            clock,
          );
          if (!valid) return false;
          // Validate the code before invoking the corpus reader or expensive KDF.
          // Any exception rolls back consumption together with account creation.
          const passwordHash = await createPasswordCredential(
            input.password,
            readVerifiedRange,
          );
          const verifiedAt = clock();
          const now = verifiedAt.getTime();
          if (!Number.isFinite(now))
            throw new TypeError("Valid server clock required");
          if (
            now >= reservation.expires_at.getTime() ||
            now >= reservation.code_expires_at.getTime()
          )
            throw new RegistrationExpiredError(
              "Registration expired before credential creation",
            );
          const userId = randomUUID();
          await tx.user.create({ data: { id: userId } });
          await tx.calendar.create({
            data: { id: randomUUID(), ownerId: userId },
          });
          await tx.userCredential.create({
            data: { userId, ...identity, passwordHash, verifiedAt },
          });
          return true;
        },
      );
      return verification.catch((error: unknown) => {
        // Classify denials only after PostgreSQL has rolled back consumption.
        if (
          error instanceof PasswordCompromisedError ||
          error instanceof RegistrationExpiredError
        )
          return false;
        throw error;
      });
    },
  };
}
