import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { RecoveryReauthDependencies } from "./recovery-reauth.js";
import type { NormalizedEmailIdentity } from "./email-identity.js";
import type { VerifiedSha1RangeReader } from "./pwned-passwords.js";
import { generateLoginCode } from "./login-code.js";
import { parseRegistrationEmail } from "./registration-email-input.js";
import {
  createPasswordCredential,
  PasswordCompromisedError,
} from "./password-credential.js";
import { revokeCredentialAuthentication } from "./session-revocation.js";
import { mutateCollaboration } from "./collaboration-mutation.js";

export type ResetAdmission = (
  identity: NormalizedEmailIdentity,
  ip: string,
  operation: "start" | "confirm",
) => Promise<boolean>;
type Options = {
  prisma: PrismaClient;
  clock: () => Date;
  hmacKey: Uint8Array;
  provider: RecoveryReauthDependencies["provider"];
  admit: ResetAdmission;
  readVerifiedRange: VerifiedSha1RangeReader;
};
type Credential = { user_id: string; password_hash: string; verified_at: Date };
type Challenge = {
  id: string;
  digest: string;
  expires_at: Date;
  issued_at: Date;
  attempts: number;
};
const lifetime = 600000;
const cooldown = 120000;
async function lockAccount(
  tx: Prisma.TransactionClient,
  identity: NormalizedEmailIdentity,
) {
  const [row] = await tx.$queryRaw<
    Credential[]
  >`SELECT c.user_id,c.password_hash,c.verified_at FROM users u JOIN user_credentials c ON u.id=c.user_id WHERE c.local_part=${identity.localPart} AND c.domain_ascii=${identity.domainAscii} FOR UPDATE OF u,c`;
  return row;
}
async function current(tx: Prisma.TransactionClient, user: string) {
  const [row] = await tx.$queryRaw<
    Challenge[]
  >`SELECT id,digest,expires_at,issued_at,attempts FROM email_password_resets WHERE user_id=${user}::uuid FOR UPDATE`;
  return row;
}
export function createEmailPasswordReset({
  prisma,
  clock,
  hmacKey,
  provider,
  admit,
  readVerifiedRange,
}: Options) {
  if (hmacKey.byteLength < 32) throw Error("Reset key unavailable");
  const key = createHmac("sha256", hmacKey)
    .update("agenda:password-reset:v1")
    .digest();
  function digest(
    account: Credential,
    identity: NormalizedEmailIdentity,
    id: string,
    code: string,
  ) {
    return createHmac("sha256", key)
      .update(
        JSON.stringify([
          account.user_id,
          account.password_hash,
          identity.localPart,
          identity.domainAscii,
          id,
          code,
        ]),
      )
      .digest();
  }
  return {
    async start(email: string, ip: string) {
      const identity = parseRegistrationEmail(email);
      if (!identity || (await admit(identity, ip, "start")) !== true) return;
      const result = await mutateCollaboration<
        | { status: "skip" }
        | { status: "ok"; mail: Parameters<Options["provider"]>[0] }
      >(prisma, async (tx, admitWrite) => {
        const account = await lockAccount(tx, identity);
        if (!account) return { status: "skip" };
        const previous = await current(tx, account.user_id);
        const now = clock();
        if (account.verified_at > now || !Number.isFinite(now.getTime()))
          return { status: "skip" };
        const live = previous && previous.expires_at > now;
        if (
          previous &&
          (now.getTime() - previous.issued_at.getTime() < cooldown ||
            (live && previous.attempts >= 5))
        )
          return { status: "skip" };
        const id = randomUUID(),
          code = generateLoginCode(),
          expiresAt = new Date(now.getTime() + lifetime);
        const hash = digest(account, identity, id, code).toString("hex");
        await admitWrite();
        await tx.$executeRaw`INSERT INTO email_password_resets(user_id,id,digest,issued_at,expires_at,attempts) VALUES (${account.user_id}::uuid,${id}::uuid,${hash},${now},${expiresAt},${live ? previous.attempts : 0}) ON CONFLICT(user_id) DO UPDATE SET id=excluded.id,digest=excluded.digest,issued_at=excluded.issued_at,expires_at=excluded.expires_at,attempts=excluded.attempts`;
        return {
          status: "ok",
          mail: { identity, code, expiresAt, idempotencyKey: id },
        };
      });
      if (result.status === "ok") {
        try {
          await provider(result.mail);
        } catch {
          /* Transport status never discloses account existence. */
        }
      }
    },
    async confirm(email: string, ip: string, code: string, password: string) {
      const identity = parseRegistrationEmail(email);
      if (
        !identity ||
        !/^[A-HJ-NP-Z2-9]{8}$/.test(code) ||
        (await admit(identity, ip, "confirm")) !== true
      )
        return "denied";
      let passwordHash: string;
      try {
        passwordHash = await createPasswordCredential(
          password,
          readVerifiedRange,
        );
      } catch (error) {
        if (error instanceof PasswordCompromisedError) return "compromised";
        throw error;
      }
      const result = await mutateCollaboration<
        { status: "denied" } | { status: "ok"; changed: boolean }
      >(prisma, async (tx, admitWrite) => {
        const account = await lockAccount(tx, identity);
        if (!account) return { status: "denied" };
        const challenge = await current(tx, account.user_id),
          now = clock();
        if (
          !challenge ||
          !Number.isFinite(now.getTime()) ||
          account.verified_at > now ||
          challenge.attempts >= 5 ||
          now < challenge.issued_at ||
          now >= challenge.expires_at
        )
          return { status: "denied" };
        await admitWrite();
        if (
          !timingSafeEqual(
            digest(account, identity, challenge.id, code),
            Buffer.from(challenge.digest, "hex"),
          )
        ) {
          await tx.$executeRaw`UPDATE email_password_resets SET attempts=attempts+1 WHERE id=${challenge.id}::uuid`;
          return { status: "ok", changed: false };
        }
        const userId = account.user_id;
        await tx.$executeRaw`DELETE FROM email_password_resets WHERE id=${challenge.id}::uuid`;
        await tx.userCredential.update({
          where: { userId },
          data: { passwordHash },
        });
        await tx.verifiedDevice.deleteMany({ where: { userId } });
        if (!(await revokeCredentialAuthentication(tx, userId, now)))
          throw Error("Reset failed");
        return { status: "ok", changed: true };
      });
      return result.status === "ok"
        ? result.changed
          ? "changed"
          : "denied"
        : result.status;
    },
  };
}
