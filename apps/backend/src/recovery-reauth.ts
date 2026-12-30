import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { NormalizedEmailIdentity } from "./email-identity.js";
import { generateLoginCode } from "./login-code.js";
import { canonicalLoginIp } from "./login-issuance-quota.js";
import { digestOpaqueToken, generateOpaqueToken } from "./opaque-token.js";
import { verifyPasswordBytes } from "./password-hash.js";
import { preparePasswordInput } from "./password-input.js";
import { replaceRecoveryCodeSet } from "./recovery-code-store.js";
import { authenticateAccessToken } from "./session-tokens.js";

const CODE_LIFETIME_MS = 600_000;
const PROOF_LIFETIME_MS = 300_000;
const RESEND_INTERVAL_MS = 120_000;
const RESEND_WINDOW_MS = 1_800_000;
const MAX_RESENDS = 3;
const MAX_ATTEMPTS = 5;
const HMAC_DOMAIN = "agenda-virtual:RECOVERY_REGENERATE:v1";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;
class RecoveryReauthExpired extends Error {}

type SessionCandidate = {
  id: string;
  userId: string;
  accessExpiresAt: Date;
  expiresAt: Date;
};

type Credential = NormalizedEmailIdentity & {
  passwordHash: string;
  verifiedAt: Date;
};

type Context = {
  session: SessionCandidate;
  credential: Credential;
};

type Challenge = {
  id: string;
  codeDigest: string;
  credentialDigest: string;
  attemptCount: number;
  createdAt: Date;
  expiresAt: Date;
  invalidatedAt: Date | null;
  proofIssuedAt: Date | null;
  proofExpiresAt: Date | null;
  proofConsumedAt: Date | null;
};

type Admission = { userId: string; ip: string } & (
  | { operation: "start"; challengeId?: undefined; requestId?: undefined }
  | { operation: "resend"; challengeId: string; requestId: string }
);

type RecoveryVerificationMail = {
  identity: NormalizedEmailIdentity;
  code: string;
  expiresAt: Date;
  idempotencyKey: string;
};

export type RecoveryReauthDependencies = {
  prisma: PrismaClient;
  hmacKey: Uint8Array;
  clock: () => Date;
  provider: (mail: RecoveryVerificationMail) => Promise<"accepted">;
  admit: (input: Admission) => Promise<boolean>;
};

function canonicalUuid(value: unknown): string | null {
  return typeof value === "string" && UUID_PATTERN.test(value)
    ? value.toLowerCase()
    : null;
}

function opaqueDigest(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    return digestOpaqueToken(value);
  } catch {
    return null;
  }
}

function currentSession(session: SessionCandidate, now: Date): boolean {
  return now < session.accessExpiresAt && now < session.expiresAt;
}

async function findSessionCandidate(
  prisma: PrismaClient,
  accessToken: unknown,
  clock: () => Date,
): Promise<SessionCandidate | null> {
  const digest = opaqueDigest(accessToken);
  if (digest === null) return null;
  const [candidate, duplicate] = await prisma.authSession.findMany({
    where: { accessTokenDigest: digest },
    select: {
      id: true,
      userId: true,
      accessExpiresAt: true,
      expiresAt: true,
      revokedAt: true,
    },
    take: 2,
  });
  if (!candidate || duplicate || candidate.revokedAt !== null) return null;
  return currentSession(candidate, clock()) ? candidate : null;
}

async function lockContext(
  tx: Prisma.TransactionClient,
  candidate: SessionCandidate,
  accessToken: unknown,
  clock: () => Date,
): Promise<Context | null> {
  const [account] = await tx.$queryRaw<Array<{ initialIssuedAt: Date | null }>>`
    SELECT recovery_initial_issued_at AS "initialIssuedAt"
    FROM users WHERE id = ${candidate.userId}::uuid FOR UPDATE
  `;
  if (!account) return null;

  const authenticated = await authenticateAccessToken(tx, accessToken, clock);
  if (
    authenticated?.userId !== candidate.userId ||
    authenticated.sessionId !== candidate.id
  )
    return null;

  if (account.initialIssuedAt === null) {
    const [history] = await tx.$queryRaw<Array<{ issued: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM recovery_codes WHERE user_id = ${candidate.userId}::uuid
      ) AS issued
    `;
    if (!history?.issued) return null;
  }

  const session = await tx.authSession.findUniqueOrThrow({
    where: { id: authenticated.sessionId },
    select: { id: true, userId: true, accessExpiresAt: true, expiresAt: true },
  });
  const [credential] = await tx.$queryRaw<Credential[]>`
    SELECT local_part AS "localPart", domain_ascii AS "domainAscii",
           password_hash AS "passwordHash", verified_at AS "verifiedAt"
    FROM user_credentials WHERE user_id = ${session.userId}::uuid FOR UPDATE
  `;
  return credential ? { session, credential } : null;
}

function credentialFingerprint(
  key: Uint8Array,
  credential: Credential,
): string {
  return createHmac("sha256", key)
    .update(`${HMAC_DOMAIN}\0credential\0`)
    .update(
      JSON.stringify([
        credential.localPart,
        credential.domainAscii,
        credential.passwordHash,
        credential.verifiedAt.toISOString(),
      ]),
    )
    .digest("hex");
}

function digestCode(
  key: Uint8Array,
  challengeId: string,
  code: string,
): string {
  return createHmac("sha256", key)
    .update(`${HMAC_DOMAIN}\0otp\0${challengeId}\0${code}`)
    .digest("hex");
}

async function lockChallenge(
  tx: Prisma.TransactionClient,
  sessionId: string,
  lookup: { challengeId: string } | { proofDigest: string },
): Promise<Challenge | undefined> {
  const filter =
    "challengeId" in lookup
      ? Prisma.sql`id = ${lookup.challengeId}::uuid`
      : Prisma.sql`proof_digest = ${lookup.proofDigest}`;
  const [challenge] = await tx.$queryRaw<Challenge[]>`
    SELECT id, code_digest AS "codeDigest", credential_digest AS "credentialDigest",
           attempt_count AS "attemptCount", created_at AS "createdAt",
           expires_at AS "expiresAt", invalidated_at AS "invalidatedAt",
           proof_issued_at AS "proofIssuedAt", proof_expires_at AS "proofExpiresAt",
           proof_consumed_at AS "proofConsumedAt"
    FROM recovery_regeneration_challenges
    WHERE session_id = ${sessionId}::uuid AND ${filter}
    FOR UPDATE
  `;
  return challenge;
}

function currentCredential(context: Context, now: Date): boolean {
  return (
    currentSession(context.session, now) && context.credential.verifiedAt <= now
  );
}

function currentChallenge(
  challenge: Challenge | undefined,
  context: Context,
  key: Uint8Array,
  now: Date,
): challenge is Challenge {
  return (
    challenge !== undefined &&
    currentCredential(context, now) &&
    challenge.credentialDigest ===
      credentialFingerprint(key, context.credential) &&
    challenge.invalidatedAt === null &&
    challenge.proofIssuedAt === null &&
    challenge.createdAt <= now &&
    now < challenge.expiresAt &&
    challenge.attemptCount < MAX_ATTEMPTS
  );
}

function currentProof(
  challenge: Challenge | undefined,
  context: Context,
  key: Uint8Array,
  now: Date,
): challenge is Challenge {
  return (
    challenge !== undefined &&
    currentCredential(context, now) &&
    challenge.credentialDigest ===
      credentialFingerprint(key, context.credential) &&
    challenge.invalidatedAt === null &&
    challenge.proofConsumedAt === null &&
    challenge.proofIssuedAt !== null &&
    challenge.proofExpiresAt !== null &&
    challenge.proofIssuedAt <= now &&
    now < challenge.proofExpiresAt
  );
}

function mailFor(
  credential: Credential,
  code: string,
  expiresAt: Date,
  idempotencyKey: string,
): RecoveryVerificationMail {
  const { localPart, domainAscii } = credential;
  return {
    identity: { localPart, domainAscii },
    code,
    expiresAt,
    idempotencyKey,
  };
}

/** Reauthorizes recovery-code regeneration for an existing, current session. */
export function createRecoveryReauthService(deps: RecoveryReauthDependencies) {
  if (!(deps.hmacKey instanceof Uint8Array) || deps.hmacKey.byteLength < 32)
    throw new RangeError("Recovery HMAC key must contain at least 32 bytes");

  const { prisma, provider, admit } = deps;
  const key = Uint8Array.from(deps.hmacKey);
  const clock = () => new Date(deps.clock());

  async function admitted(input: Admission): Promise<boolean> {
    try {
      return (await admit(input)) === true;
    } catch {
      return false;
    }
  }

  async function withSession<T>(
    candidate: SessionCandidate,
    accessToken: unknown,
    operation: (
      tx: Prisma.TransactionClient,
      context: Context,
    ) => Promise<T | null>,
  ): Promise<T | null> {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const context = await lockContext(tx, candidate, accessToken, clock);
          return context ? operation(tx, context) : null;
        },
        { isolationLevel: "ReadCommitted" },
      );
    } catch (error) {
      if (error instanceof RecoveryReauthExpired) return null;
      throw error;
    }
  }

  async function dispatch(mail: RecoveryVerificationMail): Promise<void> {
    try {
      await provider(mail);
    } catch {
      // Committed quota and the challenge's original lifetime survive provider failure.
    }
  }

  return {
    async start({
      accessToken,
      password,
      requestId: rawRequestId,
      ip: sourceIp,
    }: {
      accessToken: unknown;
      password: unknown;
      requestId: unknown;
      ip: string;
    }): Promise<{ challengeId: string } | { expired: true } | null> {
      const ip = canonicalLoginIp(sourceIp);
      const requestId = canonicalUuid(rawRequestId);
      if (ip === null || requestId === null) return null;
      const candidate = await findSessionCandidate(prisma, accessToken, clock);
      if (
        !candidate ||
        !(await admitted({ userId: candidate.userId, ip, operation: "start" }))
      )
        return null;

      const credential = await prisma.userCredential.findUnique({
        where: { userId: candidate.userId },
        select: {
          localPart: true,
          domainAscii: true,
          verifiedAt: true,
          passwordHash: true,
        },
      });
      if (!credential) return null;

      let bytes: Buffer;
      try {
        bytes = preparePasswordInput(password);
      } catch {
        return null;
      }
      try {
        if (!(await verifyPasswordBytes(bytes, credential.passwordHash)))
          return null;
      } finally {
        bytes.fill(0);
      }

      const credentialDigest = credentialFingerprint(key, credential);
      const result = await withSession(
        candidate,
        accessToken,
        async (tx, context) => {
          const now = clock();
          if (
            !currentCredential(context, now) ||
            credentialFingerprint(key, context.credential) !== credentialDigest
          )
            return null;

          const [receipt] = await tx.$queryRaw<Array<{ challenge_id: string }>>`
            SELECT challenge_id FROM recovery_reauth_start_receipts
            WHERE session_id = ${context.session.id}::uuid AND request_id = ${requestId}::uuid
          `;
          if (receipt) {
            const challenge = await lockChallenge(tx, context.session.id, {
              challengeId: receipt.challenge_id,
            });
            const afterWait = clock();
            if (!currentChallenge(challenge, context, key, afterWait))
              return { expired: true as const };
            return { challengeId: receipt.challenge_id };
          }

          const existing = await tx.recoveryRegenerationChallenge.findFirst({
            where: {
              session: {
                userId: candidate.userId,
                revokedAt: null,
                expiresAt: { gt: now },
              },
              credentialDigest,
              expiresAt: { gt: now },
              invalidatedAt: null,
              proofIssuedAt: null,
            },
            select: { id: true, sessionId: true },
          });
          if (existing) {
            // After a lost response or closed panel, only the same session
            // with a freshly verified password may recover the active ID.
            if (existing.sessionId !== context.session.id) return null;
            const challenge = await lockChallenge(tx, context.session.id, {
              challengeId: existing.id,
            });
            const current = clock();
            if (!currentChallenge(challenge, context, key, current))
              return null;
            await tx.$executeRaw`
              INSERT INTO recovery_reauth_start_receipts (session_id, request_id, challenge_id, created_at)
              VALUES (${context.session.id}::uuid, ${requestId}::uuid, ${existing.id}::uuid, ${current})
            `;
            const finalSession = await authenticateAccessToken(
              tx,
              accessToken,
              clock,
            );
            if (
              finalSession?.userId !== context.session.userId ||
              finalSession.sessionId !== context.session.id ||
              !currentChallenge(challenge, context, key, clock())
            )
              throw new RecoveryReauthExpired();
            return { challengeId: existing.id };
          }

          const challengeId = randomUUID();
          const code = generateLoginCode();
          const expiresAt = new Date(now.getTime() + CODE_LIFETIME_MS);
          await tx.recoveryRegenerationChallenge.create({
            data: {
              id: challengeId,
              sessionId: context.session.id,
              codeDigest: digestCode(key, challengeId, code),
              credentialDigest,
              createdAt: now,
              expiresAt,
            },
          });
          await tx.$executeRaw`
            INSERT INTO recovery_reauth_start_receipts (session_id, request_id, challenge_id, created_at)
            VALUES (${context.session.id}::uuid, ${requestId}::uuid, ${challengeId}::uuid, ${now})
          `;
          const finalSession = await authenticateAccessToken(
              tx,
              accessToken,
              clock,
            ),
            finishedAt = clock();
          if (
            finalSession?.userId !== context.session.userId ||
            finalSession.sessionId !== context.session.id ||
            !currentCredential(context, finishedAt) ||
            finishedAt >= expiresAt
          )
            throw new RecoveryReauthExpired();
          return {
            challengeId,
            mail: mailFor(context.credential, code, expiresAt, challengeId),
          };
        },
      );
      if (!result) return null;
      if ("expired" in result) return { expired: true };
      if (result.mail) await dispatch(result.mail);
      return { challengeId: result.challengeId };
    },

    async resend({
      accessToken,
      challengeId: rawChallengeId,
      requestId: rawRequestId,
      ip: sourceIp,
    }: {
      accessToken: unknown;
      challengeId: unknown;
      requestId: unknown;
      ip: string;
    }): Promise<void> {
      const ip = canonicalLoginIp(sourceIp);
      const challengeId = canonicalUuid(rawChallengeId);
      const requestId = canonicalUuid(rawRequestId);
      if (ip === null || challengeId === null || requestId === null) return;
      const candidate = await findSessionCandidate(prisma, accessToken, clock);
      if (!candidate) return;

      const owned = await prisma.recoveryRegenerationChallenge.findFirst({
        where: { id: challengeId, sessionId: candidate.id },
        select: {
          id: true,
          resendEvents: { where: { requestId }, take: 1, select: { id: true } },
        },
      });
      if (
        !owned ||
        owned.resendEvents.length ||
        !(await admitted({
          userId: candidate.userId,
          ip,
          operation: "resend",
          challengeId,
          requestId,
        }))
      )
        return;

      const mail = await withSession(
        candidate,
        accessToken,
        async (tx, context) => {
          const challenge = await lockChallenge(tx, context.session.id, {
            challengeId,
          });
          const now = clock();
          if (
            !currentChallenge(challenge, context, key, now) ||
            now.getTime() - challenge.createdAt.getTime() < RESEND_INTERVAL_MS
          )
            return null;

          const duplicate = await tx.recoveryRegenerationResendEvent.findUnique(
            {
              where: { challengeId_requestId: { challengeId, requestId } },
              select: { id: true },
            },
          );
          if (duplicate) return null;

          const recent = await tx.recoveryRegenerationResendEvent.findMany({
            where: {
              challenge: { session: { userId: candidate.userId } },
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
          const codeDigest = digestCode(key, challengeId, code);
          if (codeDigest === challenge.codeDigest) return null;

          const id = randomUUID();
          await tx.recoveryRegenerationResendEvent.create({
            data: { id, challengeId, requestId, reservedAt: now },
          });
          await tx.recoveryRegenerationChallenge.update({
            where: { id: challengeId },
            data: { codeDigest },
          });
          return mailFor(context.credential, code, challenge.expiresAt, id);
        },
      );
      if (mail) await dispatch(mail);
    },

    async verify({
      accessToken,
      challengeId: rawChallengeId,
      code,
    }: {
      accessToken: unknown;
      challengeId: unknown;
      code: unknown;
    }): Promise<{ proof: string } | null> {
      const challengeId = canonicalUuid(rawChallengeId);
      if (challengeId === null) return null;
      const candidate = await findSessionCandidate(prisma, accessToken, clock);
      if (!candidate) return null;

      return withSession(candidate, accessToken, async (tx, context) => {
        const challenge = await lockChallenge(tx, context.session.id, {
          challengeId,
        });
        const now = clock();
        if (!currentChallenge(challenge, context, key, now)) return null;

        const matches =
          typeof code === "string" &&
          CODE_PATTERN.test(code) &&
          timingSafeEqual(
            Buffer.from(digestCode(key, challengeId, code), "hex"),
            Buffer.from(challenge.codeDigest, "hex"),
          );
        if (!matches) {
          await tx.recoveryRegenerationChallenge.update({
            where: { id: challengeId },
            data: { attemptCount: { increment: 1 } },
          });
          return null;
        }

        const proof = generateOpaqueToken();
        await tx.recoveryRegenerationChallenge.update({
          where: { id: challengeId },
          data: {
            proofDigest: digestOpaqueToken(proof),
            proofIssuedAt: now,
            proofExpiresAt: new Date(now.getTime() + PROOF_LIFETIME_MS),
          },
        });
        const finalSession = await authenticateAccessToken(
          tx,
          accessToken,
          clock,
        );
        if (
          finalSession?.userId !== context.session.userId ||
          finalSession.sessionId !== context.session.id ||
          !currentChallenge(challenge, context, key, clock())
        )
          throw new RecoveryReauthExpired();
        return { proof };
      });
    },

    async regenerate({
      accessToken,
      proof,
    }: {
      accessToken: unknown;
      proof: unknown;
    }): Promise<string[] | null> {
      const proofDigest = opaqueDigest(proof);
      if (proofDigest === null) return null;
      const candidate = await findSessionCandidate(prisma, accessToken, clock);
      if (!candidate) return null;

      return withSession(candidate, accessToken, async (tx, context) => {
        const challenge = await lockChallenge(tx, context.session.id, {
          proofDigest,
        });
        if (!currentProof(challenge, context, key, clock())) return null;

        // Standalone code consumption can hold a recovery row without the user lock.
        // Finish that wait before checking the proof and session deadlines again.
        await tx.$queryRaw`
          SELECT id FROM recovery_codes
          WHERE user_id = ${candidate.userId}::uuid AND revoked_at IS NULL
          ORDER BY id FOR UPDATE
        `;
        const now = clock();
        if (!currentProof(challenge, context, key, now)) return null;

        const codes = await replaceRecoveryCodeSet(tx, candidate.userId, now);
        if (!codes) return null;
        await tx.recoveryRegenerationChallenge.update({
          where: { id: challenge.id },
          data: { proofConsumedAt: now },
        });
        await tx.recoveryRegenerationChallenge.updateMany({
          where: {
            id: { not: challenge.id },
            session: { userId: candidate.userId },
            invalidatedAt: null,
            proofConsumedAt: null,
          },
          data: { invalidatedAt: now },
        });
        const finalSession = await authenticateAccessToken(
          tx,
          accessToken,
          clock,
        );
        if (
          finalSession?.userId !== context.session.userId ||
          finalSession.sessionId !== context.session.id ||
          !currentProof(challenge, context, key, clock())
        )
          throw new RecoveryReauthExpired();
        return codes;
      });
    },
  };
}
