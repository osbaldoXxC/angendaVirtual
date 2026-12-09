import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import type { NormalizedEmailIdentity } from "./email-identity.js";
import { digestLoginCode, generateLoginCode } from "./login-code.js";
import {
  canonicalLoginIp,
  digestLoginIssuanceIp,
  hasLoginIssuanceCapacity,
  lockLoginIssuanceIp,
} from "./login-issuance-quota.js";
import { digestOpaqueToken, generateOpaqueToken } from "./opaque-token.js";
import { hashPasswordBytes, verifyPasswordBytes } from "./password-hash.js";
import { preparePasswordInput } from "./password-input.js";
import { parseRegistrationEmail } from "./registration-email-input.js";
import { guardedRegistrationTransaction } from "./registration-guard.js";

const LOGIN_WINDOW_MS = 600_000;

type LoginAdmission = {
  identity: NormalizedEmailIdentity;
  ip: string;
};

type LoginVerificationMail = {
  identity: NormalizedEmailIdentity;
  code: string;
  expiresAt: Date;
  idempotencyKey: string;
};

export type LoginStartDependencies = {
  prisma: PrismaClient;
  reserveAdmission: (input: LoginAdmission) => Promise<boolean>;
  provider: (mail: LoginVerificationMail) => Promise<"accepted">;
  hmacKey: Uint8Array;
  issuanceIpKey: Uint8Array;
  clock: () => Date;
  journal?: ExperimentalJournalOptions;
};

/**
 * Starts the first proof-bound LOGIN challenge without issuing a session.
 * The caller supplies the trusted source IP. Admission must return true before
 * any lookup or KDF. Effective issuance quotas are checked in PostgreSQL.
 */
export function createLoginStartService(deps: LoginStartDependencies) {
  if (deps.hmacKey.byteLength < 32)
    throw new RangeError("LOGIN HMAC key must contain at least 32 bytes");
  if (
    !(deps.issuanceIpKey instanceof Uint8Array) ||
    deps.issuanceIpKey.byteLength < 32
  )
    throw new RangeError("LOGIN IP HMAC key must contain at least 32 bytes");

  const issuanceIpKey = Buffer.from(deps.issuanceIpKey);
  if (issuanceIpKey.equals(deps.hmacKey))
    throw new RangeError(
      "LOGIN IP HMAC key must differ from the code HMAC key",
    );

  const key = Uint8Array.from(deps.hmacKey);
  const { prisma, reserveAdmission, provider, clock } = deps;
  return {
    async start(input: {
      email: string;
      password: string;
      ip: string;
    }): Promise<{ challengeId: string; attemptToken: string } | null> {
      const identity = parseRegistrationEmail(input.email);
      const ip = canonicalLoginIp(input.ip);
      if (
        !identity ||
        ip === null ||
        typeof reserveAdmission !== "function" ||
        !deps.journal ||
        deps.journal.prisma !== prisma
      )
        return null;

      try {
        if ((await reserveAdmission({ identity, ip })) !== true) return null;
      } catch {
        return null;
      }

      let passwordBytes: Buffer;
      try {
        passwordBytes = preparePasswordInput(input.password);
      } catch (error) {
        if (error instanceof TypeError || error instanceof RangeError)
          return null;
        throw error;
      }

      let credential: { userId: string; passwordHash: string } | null;
      try {
        credential = await prisma.userCredential.findUnique({
          where: { localPart_domainAscii: identity },
          select: { userId: true, passwordHash: true },
        });
        if (!credential) {
          // Absent accounts still perform the approved Argon2id work.
          await hashPasswordBytes(passwordBytes);
          return null;
        }
        if (
          !(await verifyPasswordBytes(passwordBytes, credential.passwordHash))
        )
          return null;
      } finally {
        passwordBytes.fill(0);
      }

      const { userId, passwordHash } = credential;
      const issuanceIpDigest = digestLoginIssuanceIp(ip, issuanceIpKey);
      let issued: {
        challengeId: string;
        expiresAt: Date;
        code: string;
        attemptToken: string;
      } | null;
      try {
        issued = await guardedRegistrationTransaction(
          prisma,
          deps.journal,
          async (tx) => {
            await lockLoginIssuanceIp(tx, issuanceIpDigest);
            const [account] = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
          `;
            if (!account) return null;
  
            const [current] = await tx.$queryRaw<Array<{ passwordHash: string }>>`
            SELECT password_hash AS "passwordHash"
            FROM user_credentials
            WHERE user_id = ${userId}::uuid
              AND local_part = ${identity.localPart}
              AND domain_ascii = ${identity.domainAscii}
            FOR UPDATE
          `;
            if (current?.passwordHash !== passwordHash) return null;
  
            const now = new Date(clock());
            if (!Number.isFinite(now.getTime())) return null;
            const active = await tx.loginChallenge.findFirst({
              where: {
                userId,
                expiresAt: { gt: now },
                OR: [{ consumedAt: null }, { attemptCount: { gte: 5 } }],
              },
              select: { id: true },
            });
            if (active) return null;
            if (
              !(await hasLoginIssuanceCapacity(tx, userId, issuanceIpDigest, now))
            )
              return null;
  
            const challengeId = randomUUID();
            const expiresAt = new Date(now.getTime() + LOGIN_WINDOW_MS);
            const code = generateLoginCode();
            const attemptToken = generateOpaqueToken();
            await tx.loginChallenge.create({
              data: {
                id: challengeId,
                userId,
                codeDigest: digestLoginCode(challengeId, code, key),
                attemptDigest: digestOpaqueToken(attemptToken),
                issuanceIpDigest,
                createdAt: now,
                expiresAt,
              },
            });
            return { challengeId, expiresAt, code, attemptToken };
          },
        );
      } catch {
        // A failed or uncertain commit must not trigger delivery or reveal identity.
        return null;
      }

      if (!issued) return null;

      // Dispatch only after commit. Acceptance or failure cannot replace the challenge.
      try {
        await provider({
          identity,
          code: issued.code,
          expiresAt: issued.expiresAt,
          idempotencyKey: issued.challengeId,
        });
      } catch {
        // The caller gets the same limited proof; only a valid code can complete LOGIN.
      }
      return {
        challengeId: issued.challengeId,
        attemptToken: issued.attemptToken,
      };
    },
  };
}
