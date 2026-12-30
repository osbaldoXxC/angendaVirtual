import { createHmac, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { NormalizedEmailIdentity } from "./email-identity.js";
import { digestOpaqueToken, generateOpaqueToken } from "./opaque-token.js";
import { parseRegistrationEmail } from "./registration-email-input.js";
import { mutateCollaboration } from "./collaboration-mutation.js";
import { authenticateAccessToken } from "./session-tokens.js";

const LIFETIME = 48 * 60 * 60_000;
type InvitationMail = {
  identity: NormalizedEmailIdentity;
  token: string;
  expiresAt: Date;
  idempotencyKey: string;
};
export type AssistantInvitationDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  hmacKey: Uint8Array;
  // Trusted admission applies the independently approved anti-abuse policy.
  admit: (input: {
    ownerId: string;
    identity: NormalizedEmailIdentity;
  }) => Promise<boolean>;
  provider: (mail: InvitationMail) => Promise<"accepted">;
};
type AcceptResult = { status: "accepted" | "unavailable" | "denied" };

function invitationDigest(token: unknown, key: Uint8Array): string | null {
  if (typeof token !== "string") return null;
  try {
    const canonicalDigest = digestOpaqueToken(token);
    return createHmac("sha256", key)
      .update("agenda-virtual:ASSISTANT-INVITATION:v1\0")
      .update(canonicalDigest)
      .digest("hex");
  } catch {
    return null;
  }
}

/** Internal service only. The application must supply trusted admission and transport. */
export function createAssistantInvitationService(
  deps: AssistantInvitationDependencies,
) {
  if (!(deps.hmacKey instanceof Uint8Array) || deps.hmacKey.byteLength < 32)
    throw new RangeError("Invitation key must contain at least 32 bytes");
  const key = Uint8Array.from(deps.hmacKey);
  return {
    /** Returns no recipient/account status and never returns the invitation token to the owner. */
    async issue(
      accessToken: unknown,
      email: unknown,
    ): Promise<"accepted" | "unauthorized" | "unavailable" | "invalid"> {
      if (typeof email !== "string") return "invalid";
      const identity = parseRegistrationEmail(email);
      if (!identity) return "invalid";
      const initial = await deps.prisma.$transaction((tx) =>
        authenticateAccessToken(tx, accessToken, deps.clock),
      );
      if (!initial) return "unauthorized";
      try {
        if ((await deps.admit({ ownerId: initial.userId, identity })) !== true)
          return "accepted";
      } catch {
        return "unavailable";
      }
      const result = await mutateCollaboration<
        | { status: "unauthorized" | "unavailable" }
        | { status: "accepted"; mail: InvitationMail }
      >(deps.prisma, async (tx, admit) => {
        const actor = await authenticateAccessToken(
          tx,
          accessToken,
          deps.clock,
        );
        if (
          !actor ||
          actor.sessionId !== initial.sessionId ||
          actor.userId !== initial.userId
        )
          return { status: "unauthorized" as const };
        const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE
        `;
        if (!calendar) return { status: "unavailable" as const };
        const current = await authenticateAccessToken(
          tx,
          accessToken,
          deps.clock,
        );
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        await admit();
        const now = deps.clock(),
          id = randomUUID(),
          token = generateOpaqueToken();
        const expiresAt = new Date(now.getTime() + LIFETIME);
        const digest = invitationDigest(token, key);
        if (!digest) return { status: "unavailable" as const };
        await tx.$executeRaw`
          INSERT INTO assistant_invitations (id, owner_id, local_part, domain_ascii, token_digest, created_at, expires_at)
          VALUES (${id}::uuid, ${actor.userId}::uuid, ${identity.localPart}, ${identity.domainAscii}, ${digest}, ${now}, ${expiresAt})
        `;
        return {
          status: "accepted" as const,
          mail: { identity, token, expiresAt, idempotencyKey: id },
        };
      });
      if ("mail" in result && result.mail) {
        try {
          await deps.provider(result.mail);
        } catch {
          /* Do not log tokens or provider responses. */
        }
      }
      return result.status;
    },

    /** Call only for an explicit acceptance action, never merely for opening a link. */
    async accept(
      accessToken: unknown,
      invitationToken: unknown,
    ): Promise<AcceptResult> {
      const digest = invitationDigest(invitationToken, key);
      if (!digest) return { status: "denied" };
      return mutateCollaboration<AcceptResult>(
        deps.prisma,
        async (tx, admit) => {
          const actor = await authenticateAccessToken(
            tx,
            accessToken,
            deps.clock,
          );
          if (!actor) return { status: "denied" };
          const [invitation] = await tx.$queryRaw<
            Array<{
              id: string;
              owner_id: string;
              local_part: string;
              domain_ascii: string;
              created_at: Date;
              expires_at: Date;
              consumed_at: Date | null;
              revoked_at: Date | null;
            }>
          >`
          SELECT id, owner_id, local_part, domain_ascii, created_at, expires_at, consumed_at, revoked_at
          FROM assistant_invitations WHERE token_digest = ${digest} FOR UPDATE
        `;
          if (!invitation || invitation.owner_id === actor.userId)
            return { status: "denied" };
          const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM calendars WHERE owner_id = ${invitation.owner_id}::uuid FOR UPDATE
        `;
          if (!calendar) return { status: "denied" };
          const [credential] = await tx.$queryRaw<
            Array<{
              local_part: string;
              domain_ascii: string;
              verified_at: Date;
            }>
          >`
          SELECT local_part, domain_ascii, verified_at FROM user_credentials WHERE user_id = ${actor.userId}::uuid FOR UPDATE
        `;
          const [link] = await tx.$queryRaw<
            Array<{ id: string; status: string }>
          >`
          SELECT id, status::text AS status FROM owner_assistant_links
          WHERE owner_id = ${invitation.owner_id}::uuid AND assistant_id = ${actor.userId}::uuid FOR UPDATE
        `;
          const current = await authenticateAccessToken(
            tx,
            accessToken,
            deps.clock,
          );
          const now = deps.clock();
          if (
            !current ||
            current.sessionId !== actor.sessionId ||
            !credential ||
            credential.verified_at > now ||
            credential.local_part !== invitation.local_part ||
            credential.domain_ascii !== invitation.domain_ascii ||
            invitation.created_at > now ||
            invitation.expires_at <= now ||
            invitation.consumed_at ||
            invitation.revoked_at
          )
            return { status: "denied" };
          // A token issued before revocation cannot reopen a link, even if unused.
          if (link) {
            const [last] = await tx.$queryRaw<Array<{ revoked: Date | null }>>`
            SELECT MAX(occurred_at) AS revoked FROM assistant_link_audit
            WHERE link_id = ${link.id}::uuid AND operation = 'REVOKE'
          `;
            if (
              (link.status === "REVOKED" && !last?.revoked) ||
              (last?.revoked && invitation.created_at <= last.revoked)
            )
              return { status: "denied" };
          }
          await admit();
          if (link?.status === "REVOKED") {
            await tx.$executeRaw`
            UPDATE owner_assistant_links SET status='ACTIVE', revision=revision+1
            WHERE id=${link.id}::uuid AND status='REVOKED'
          `;
          }
          const linkId = link?.id ?? randomUUID();
          if (!link)
            await tx.$executeRaw`
          INSERT INTO owner_assistant_links (id, owner_id, assistant_id, status, revision)
          VALUES (${linkId}::uuid, ${invitation.owner_id}::uuid, ${actor.userId}::uuid, 'ACTIVE', 1)
        `;
          await tx.$executeRaw`UPDATE assistant_invitations SET consumed_at = ${now} WHERE id = ${invitation.id}::uuid`;
          await tx.$executeRaw`
          INSERT INTO assistant_link_audit (id, link_id, actor_id, operation, occurred_at)
          VALUES (${randomUUID()}::uuid, ${linkId}::uuid, ${actor.userId}::uuid, 'ACCEPT_INVITATION', ${now})
        `;
          return { status: "accepted" };
        },
      );
    },
  };
}
