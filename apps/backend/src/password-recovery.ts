import type { PrismaClient } from "@prisma/client";
import { canonicalLoginIp } from "./login-issuance-quota.js";
import {
  createPasswordCredential,
  PasswordCompromisedError,
} from "./password-credential.js";
import { consumeRecoveryCode } from "./recovery-code-store.js";
import { parseRegistrationEmail } from "./registration-email-input.js";
import { revokeCredentialAuthentication } from "./session-revocation.js";

type RecoveryIdentity = NonNullable<ReturnType<typeof parseRegistrationEmail>>;

export type PasswordRecoveryDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  readVerifiedRange: Parameters<typeof createPasswordCredential>[1];
  admit: (input: {
    identity: RecoveryIdentity;
    ip: string;
  }) => Promise<boolean>;
};

/** Recover one credential without issuing a session or exposing account status. */
export function createPasswordRecoveryService({
  prisma,
  clock,
  readVerifiedRange,
  admit,
}: PasswordRecoveryDependencies) {
  return async function recover({
    email,
    code,
    password,
    ip,
  }: {
    email: string;
    code: string;
    password: string;
    ip: string;
  }): Promise<void> {
    const identity = parseRegistrationEmail(email);
    const address = canonicalLoginIp(ip);
    if (!identity || address === null) return;
    if ((await admit({ identity, ip: address })) !== true) return;

    // Perform the password policy check before the account lookup for all
    // admitted attempts, including unknown accounts.
    let passwordHash: string;
    try {
      passwordHash = await createPasswordCredential(
        password,
        readVerifiedRange,
      );
    } catch (error) {
      if (error instanceof PasswordCompromisedError) return;
      throw error;
    }

    const candidate = await prisma.userCredential.findUnique({
      where: { localPart_domainAscii: identity },
      select: { userId: true },
    });
    if (!candidate) return;
    const { userId } = candidate;
    await prisma.$transaction(async (transaction) => {
      // Issuance and regeneration take this same account lock. Recheck the
      // identifier in case the credential changed before the transaction.
      const [owner] = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
      `;
      if (!owner) return;
      const credential = await transaction.userCredential.findUnique({
        where: { userId },
        select: { localPart: true, domainAscii: true },
      });
      if (
        credential?.localPart !== identity.localPart ||
        credential.domainAscii !== identity.domainAscii
      )
        return;

      const now = clock();
      if (!Number.isFinite(now.getTime()))
        throw new Error("Invalid recovery clock");
      if (!(await consumeRecoveryCode(transaction, userId, code, now))) return;
      await transaction.userCredential.update({
        where: { userId },
        data: { passwordHash },
      });
      if (!(await revokeCredentialAuthentication(transaction, userId, now))) {
        throw new Error("Could not revoke recovered account authentication");
      }
    });
  };
}
