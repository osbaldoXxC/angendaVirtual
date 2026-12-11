import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import { guardedRegistrationTransaction } from "./registration-guard.js";
import { generateOpaqueToken, digestOpaqueToken } from "./opaque-token.js";
import { parseRegistrationEmail } from "./registration-email-input.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { InvitationRollback } from "./assistant-invitation-rollback.js";

type Dependencies = {
  prisma: PrismaClient;
  journal?: ExperimentalJournalOptions;
  clock: () => Date;
  isWriteProtected: (tx: Prisma.TransactionClient) => Promise<boolean>;
  // The deployment must provide an atomic durable abuse-control policy.
  admit: (tx: Prisma.TransactionClient, ownerId: string) => Promise<boolean>;
  deliver: (message: { id: string; email: string; token: string }) => Promise<void>;
};

export function createAssistantInvitationService(dependencies: Dependencies) {
  return {
    async issue(accessToken: unknown, email: unknown) {
      const identity = parseRegistrationEmail(email);
      if (!identity) return { status: "invalid" } as const;
      const token = generateOpaqueToken();
      const digest = digestOpaqueToken(token);
      const id = randomUUID();
      let result: "issued" | "unauthorized" | "write-unavailable" | "rate-limited";
      try {
      result = await guardedRegistrationTransaction(dependencies.prisma, dependencies.journal, async (tx) => {
        const session = await authenticateAccessToken(tx, accessToken, dependencies.clock);
        if (!session) return "unauthorized" as const;
        if (!(await dependencies.isWriteProtected(tx))) return "write-unavailable" as const;
        const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM calendars WHERE owner_id = ${session.userId}::uuid FOR UPDATE`;
        if (!calendar) return "unauthorized" as const;
        if (!(await dependencies.admit(tx, session.userId))) return "rate-limited" as const;
        if (!(await authenticateAccessToken(tx, accessToken, dependencies.clock))) throw new InvitationRollback("unauthorized");
        const now = dependencies.clock();
        if (!Number.isFinite(now.getTime())) throw new TypeError("Valid server clock required");
        const expiresAt = new Date(now.getTime() + 48 * 60 * 60 * 1000);
        await tx.$executeRaw`INSERT INTO assistant_invitations
          (id, owner_id, local_part, domain_ascii, token_digest, created_at, expires_at)
          VALUES (${id}::uuid, ${session.userId}::uuid, ${identity.localPart}, ${identity.domainAscii}, ${digest}, ${now}, ${expiresAt})`;
        if (!(await dependencies.isWriteProtected(tx))) throw new InvitationRollback("write-unavailable");
        if (!(await authenticateAccessToken(tx, accessToken, dependencies.clock))) throw new InvitationRollback("unauthorized");
        return "issued" as const;
      });
      } catch (error) {
        if (error instanceof InvitationRollback) return { status: error.status };
        throw error;
      }
      if (result !== "issued") return { status: result };
      // The token is never persisted in cleartext; failure does not reveal whether
      // the mailbox belongs to an account, and no delivery success is assumed.
      try {
        await dependencies.deliver({ id, email: `${identity.localPart}@${identity.domainAscii}`, token });
      } catch {
        // No retry with the lost token; a later separately admitted invitation is required.
      }
      return { status: "issued" } as const;
    },
  };
}
