import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { NormalizedEmailIdentity } from "./email-identity.js";
import { digestLoginCode, generateLoginCode } from "./login-code.js";
import type { LoginStartDependencies } from "./login-start.js";
import { digestOpaqueToken } from "./opaque-token.js";
import { guardedRegistrationTransaction } from "./registration-guard.js";

const RESEND_INTERVAL_MS = 120_000;
const RESEND_WINDOW_MS = 1_800_000;
const MAX_RESENDS = 3;
const MAX_ATTEMPTS = 5;

const uuid = z
  .uuid()
  .length(36)
  .transform((value) => value.toLowerCase());
const resendInput = z.strictObject({
  challengeId: uuid,
  requestId: uuid,
  attemptToken: z.string().length(43),
  ip: z.string().refine((value) => isIP(value) !== 0),
});

type LoginResendInput = z.input<typeof resendInput>;

export type LoginResendDependencies = Pick<
  LoginStartDependencies,
  "prisma" | "clock" | "hmacKey" | "provider" | "journal"
> & {
  /** If admission consumes quota, it must deduplicate by the canonical
   * challengeId and requestId pair supplied for retries of the same action. */
  admit: (input: {
    identity: NormalizedEmailIdentity;
    ip: string;
    challengeId: string;
    requestId: string;
  }) => Promise<boolean>;
};

type AuthorizedAttempt = {
  challengeId: string;
  attemptDigest: string;
  userId: string;
  identity: NormalizedEmailIdentity;
};

type LockedChallenge = {
  userId: string;
  attemptDigest: string | null;
  codeDigest: string;
  attemptCount: number;
  consumedAt: Date | null;
  createdAt: Date;
  expiresAt: Date;
};

type LockedAttempt = { challenge: LockedChallenge; verifiedAt: Date };

type ResendReservation = {
  id: string;
  code: string;
  codeDigest: string;
  expiresAt: Date;
};

async function lockAuthorizedAttempt(
  tx: Prisma.TransactionClient,
  attempt: AuthorizedAttempt,
): Promise<LockedAttempt | null> {
  // LOGIN completion also locks the challenge before the user row.
  const [challenge] = await tx.$queryRaw<LockedChallenge[]>`
    SELECT user_id AS "userId", attempt_digest AS "attemptDigest",
           code_digest AS "codeDigest", attempt_count AS "attemptCount",
           consumed_at AS "consumedAt", created_at AS "createdAt",
           expires_at AS "expiresAt"
    FROM login_challenges
    WHERE id = ${attempt.challengeId}::uuid
    FOR UPDATE
  `;
  if (
    !challenge ||
    challenge.userId !== attempt.userId ||
    challenge.attemptDigest !== attempt.attemptDigest
  )
    return null;

  const [account] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE id = ${challenge.userId}::uuid FOR UPDATE
  `;
  if (!account) return null;

  const [credential] = await tx.$queryRaw<Array<{ verifiedAt: Date }>>`
    SELECT verified_at AS "verifiedAt"
    FROM user_credentials
    WHERE user_id = ${account.id}::uuid
      AND local_part = ${attempt.identity.localPart}
      AND domain_ascii = ${attempt.identity.domainAscii}
    FOR UPDATE
  `;
  return credential ? { challenge, verifiedAt: credential.verifiedAt } : null;
}

function isCurrent(
  {
    challenge,
    verifiedAt,
  }: {
    challenge: Pick<
      LockedChallenge,
      "createdAt" | "expiresAt" | "consumedAt" | "attemptCount"
    >;
    verifiedAt: Date;
  },
  now: Date,
): boolean {
  return (
    now.getTime() >= verifiedAt.getTime() &&
    now.getTime() >= challenge.createdAt.getTime() &&
    now.getTime() < challenge.expiresAt.getTime() &&
    challenge.consumedAt === null &&
    challenge.attemptCount < MAX_ATTEMPTS
  );
}

async function reserveResend(
  deps: LoginResendDependencies,
  attempt: AuthorizedAttempt,
  requestId: string,
  key: Uint8Array,
): Promise<ResendReservation | null> {
  const { challengeId, userId } = attempt;
  return guardedRegistrationTransaction(
    deps.prisma,
    deps.journal,
    async (tx) => {
      const authorized = await lockAuthorizedAttempt(tx, attempt);
      if (!authorized) return null;
      const { challenge } = authorized;
      const now = new Date(deps.clock());
      if (
        !isCurrent(authorized, now) ||
        now.getTime() - challenge.createdAt.getTime() < RESEND_INTERVAL_MS
      )
        return null;

      const duplicate = await tx.loginResendEvent.findUnique({
        where: { challengeId_requestId: { challengeId, requestId } },
        select: { id: true },
      });
      if (duplicate) return null;

      // With the user locked, read reservations committed by any preceding holder.
      const recent = await tx.loginResendEvent.findMany({
        where: {
          challenge: { userId },
          reservedAt: { gt: new Date(now.getTime() - RESEND_WINDOW_MS) },
        },
        orderBy: { reservedAt: "desc" },
        take: MAX_RESENDS,
        select: { reservedAt: true },
      });
      const latest = recent[0];
      if (
        recent.length >= MAX_RESENDS ||
        (latest &&
          now.getTime() - latest.reservedAt.getTime() < RESEND_INTERVAL_MS)
      )
        return null;

      const code = generateLoginCode();
      const codeDigest = digestLoginCode(challengeId, code, key);
      if (codeDigest === challenge.codeDigest) return null;

      const id = randomUUID();
      await tx.loginResendEvent.create({
        data: { id, challengeId, requestId, reservedAt: now, codeDigest },
      });
      await tx.loginChallenge.update({
        where: { id: challengeId },
        data: { codeDigest },
      });
      return { id, code, codeDigest, expiresAt: challenge.expiresAt };
    },
  );
}

async function claimResend(
  prisma: PrismaClient,
  attempt: AuthorizedAttempt,
  reservation: ResendReservation,
  clock: () => Date,
  journal: LoginResendDependencies["journal"],
): Promise<boolean> {
  return guardedRegistrationTransaction(prisma, journal, async (tx) => {
    const authorized = await lockAuthorizedAttempt(tx, attempt);
    if (!authorized) return false;

    const [event] = await tx.$queryRaw<
      Array<{ reservedAt: Date; codeDigest: string; status: string }>
    >`
      SELECT reserved_at AS "reservedAt", code_digest AS "codeDigest", status::text AS status
      FROM login_resend_events
      WHERE id = ${reservation.id}::uuid AND challenge_id = ${attempt.challengeId}::uuid
      FOR UPDATE
    `;
    const now = new Date(clock());
    if (
      !event ||
      event.status !== "RESERVED" ||
      event.codeDigest !== reservation.codeDigest ||
      event.codeDigest !== authorized.challenge.codeDigest ||
      now.getTime() < event.reservedAt.getTime() ||
      authorized.challenge.expiresAt.getTime() !==
        reservation.expiresAt.getTime() ||
      !isCurrent(authorized, now)
    )
      return false;

    await tx.loginResendEvent.update({
      where: { id: reservation.id },
      data: { status: "SENDING" },
    });
    return true;
  });
}

/** Resends only for the original LOGIN proof. The caller supplies a trusted
 * source IP and a request UUID stable across retries of the same action. */
export function createLoginResendService(deps: LoginResendDependencies) {
  if (deps.hmacKey.byteLength < 32)
    throw new RangeError("LOGIN HMAC key must contain at least 32 bytes");

  const key = Uint8Array.from(deps.hmacKey);
  const { prisma, admit, provider, clock } = deps;
  return {
    async resend(input: LoginResendInput): Promise<void> {
      const parsed = resendInput.safeParse(input);
      if (
        !parsed.success ||
        typeof admit !== "function" ||
        !deps.journal ||
        deps.journal.prisma !== prisma
      )
        return;
      const { challengeId, requestId, ip, attemptToken } = parsed.data;
      let attemptDigest: string;
      try {
        attemptDigest = digestOpaqueToken(attemptToken);
      } catch (error) {
        if (error instanceof TypeError) return;
        throw error;
      }

      const candidate = await prisma.loginChallenge.findFirst({
        where: { id: challengeId, attemptDigest },
        select: {
          userId: true,
          createdAt: true,
          expiresAt: true,
          consumedAt: true,
          attemptCount: true,
          user: {
            select: {
              credential: {
                select: {
                  localPart: true,
                  domainAscii: true,
                  verifiedAt: true,
                },
              },
            },
          },
          resendEvents: { where: { requestId }, select: { id: true }, take: 1 },
        },
      });
      const credential = candidate?.user.credential;
      if (!candidate || !credential || candidate.resendEvents.length > 0)
        return;
      const { localPart, domainAscii, verifiedAt } = credential;
      if (!isCurrent({ challenge: candidate, verifiedAt }, new Date(clock())))
        return;

      const identity = { localPart, domainAscii };
      try {
        if (
          (await admit({
            identity: { ...identity },
            ip,
            challengeId,
            requestId,
          })) !== true
        )
          return;
      } catch {
        return;
      }

      const attempt = {
        challengeId,
        userId: candidate.userId,
        attemptDigest,
        identity,
      };
      let reservation: ResendReservation | null;
      try {
        reservation = await reserveResend(deps, attempt, requestId, key);
        if (
          !reservation ||
          !(await claimResend(prisma, attempt, reservation, clock, deps.journal))
        )
          return;
      } catch {
        // No transport when reservation or claim acknowledgement is uncertain.
        return;
      }

      // Claim is committed before transport. An interrupted send cannot be retried
      // by replaying the request UUID, and acceptance only records provider state.
      let accepted = false;
      try {
        accepted =
          (await provider({
            identity,
            code: reservation.code,
            expiresAt: reservation.expiresAt,
            idempotencyKey: reservation.id,
          })) === "accepted";
      } catch {
        // Store only the outcome, without provider errors or message contents.
      }
      try {
        await guardedRegistrationTransaction(prisma, deps.journal, (tx) =>
          tx.loginResendEvent.updateMany({
            where: { id: reservation.id, status: "SENDING" },
            data: { status: accepted ? "PROVIDER_ACCEPTED" : "PROVIDER_FAILED" },
          }),
        );
      } catch {
        // The durable claim prevents replay even if recording is unconfirmed.
      }
    },
  };
}
