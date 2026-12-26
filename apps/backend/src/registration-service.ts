import { registerDevice, type DeviceEnrollment } from "./trusted-device.js";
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
  parseEmail: (email: string) => NormalizedEmailIdentity;
  provider: (mail: RegistrationVerificationMail) => Promise<"accepted">;
  readVerifiedRange: VerifiedSha1RangeReader;
  hmacKey: Uint8Array;
  clock: () => Date;
  admit: (input: {
    operation:
      "registration-start" | "registration-resend" | "registration-verify";
    identity: NormalizedEmailIdentity;
    ip: string;
  }) => Promise<boolean>;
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
  const { prisma, parseEmail, provider, clock, readVerifiedRange, admit } =
    deps;
  async function admitted(
    operation:
      "registration-start" | "registration-resend" | "registration-verify",
    identity: NormalizedEmailIdentity,
    ip: string,
  ): Promise<boolean> {
    try {
      return (
        typeof admit === "function" &&
        (await admit({ operation, identity, ip })) === true
      );
    } catch {
      return false;
    }
  }
  const existingAccount = (identity: NormalizedEmailIdentity) =>
    prisma.userCredential.findUnique({
      where: { localPart_domainAscii: identity },
      select: { userId: true },
    });

  return {
    async register(input: { email: string; ip: string }): Promise<void> {
      const identity = parseEmail(input.email);
      if (!(await admitted("registration-start", identity, input.ip))) return;
      if (await existingAccount(identity)) return;
      const result = await reserveRegistrationIdentity(
        prisma,
        identity,
        key,
        clock,
      );
      if (result.status !== "created") return;
      const challenge = await prisma.registrationReservation.findUniqueOrThrow({
        where: { id: result.challengeId },
      });
      try {
        await provider({
          identity,
          code: result.code,
          expiresAt: challenge.codeExpiresAt,
          idempotencyKey: result.challengeId,
        });
      } catch {
        // Acceptance is not delivery. A failure never creates credentials and
        // the reservation remains available to the quota-controlled resend.
      }
    },

    async resend(input: { email: string; ip: string }): Promise<void> {
      const identity = parseEmail(input.email);
      if (!(await admitted("registration-resend", identity, input.ip))) return;
      if (await existingAccount(identity)) return;
      await requestRegistrationResend(prisma, identity, key, provider, clock);
    },

    async verify(input: {
      device?: DeviceEnrollment;
      email: string;
      code: string;
      password: string;
      ip: string;
    }): Promise<boolean> {
      const identity = parseEmail(input.email);
      if (!(await admitted("registration-verify", identity, input.ip)))
        return false;
      if (!/^[A-Z2-9]{8}$/.test(input.code)) return false;
      const verification = prisma.$transaction(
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
          if (input.device)
            await registerDevice(tx, userId, input.device, verifiedAt);
          return true;
        },
        { timeout: 30000 },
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
