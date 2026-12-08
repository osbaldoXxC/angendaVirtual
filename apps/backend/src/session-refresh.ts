import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { digestRefreshToken, generateRefreshToken } from "./refresh-token.js";
import { digestOpaqueToken, generateOpaqueToken } from "./opaque-token.js";
import { recordSessionSecurityEvent } from "./session-security-audit.js";

const ACCESS_LIFETIME_MS = 15 * 60_000;

export type RotatedTokens = {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
};

/** Rotates tokens; replay revokes the family. Live callers must pass a clock
 * callback; a fixed Date is retained for deterministic fixtures only. */
export async function rotateSessionTokens(
  transaction: Prisma.TransactionClient,
  presentedRefreshToken: unknown,
  clock: Date | (() => Date),
): Promise<RotatedTokens | null> {
  if (typeof presentedRefreshToken !== "string") return null;
  let digest: string;
  try {
    digest = digestRefreshToken(presentedRefreshToken);
  } catch {
    return null;
  }

  const [refresh] = await transaction.$queryRaw<
    Array<{
      id: string;
      session_id: string;
      consumed_at: Date | null;
    }>
  >`
    SELECT id, session_id, consumed_at
    FROM refresh_tokens WHERE digest = ${digest} FOR UPDATE
  `;
  if (refresh === undefined) return null;

  const [session] = await transaction.$queryRaw<
    Array<{
      id: string;
      user_id: string;
      expires_at: Date;
      revoked_at: Date | null;
      containment_action: string | null;
    }>
  >`
    SELECT id, user_id, expires_at, revoked_at, containment_action
    FROM auth_sessions WHERE id = ${refresh.session_id}::uuid FOR UPDATE
  `;
  const now = typeof clock === "function" ? clock() : clock;
  if (
    session === undefined ||
    session.revoked_at !== null ||
    session.containment_action !== null ||
    session.expires_at.getTime() <= now.getTime()
  ) {
    return null;
  }
  if (refresh.consumed_at !== null) {
    const revoked = await transaction.authSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: now },
    });
    if (revoked.count === 1) {
      await recordSessionSecurityEvent(transaction, {
        ownerId: session.user_id,
        sessionId: session.id,
        actor: null,
        action: "REFRESH_REPLAY",
        occurredAt: now,
      });
    }
    return null;
  }

  const nextRefreshToken = generateRefreshToken();
  const nextAccessToken = generateOpaqueToken();
  const accessExpiresAt = new Date(
    Math.min(now.getTime() + ACCESS_LIFETIME_MS, session.expires_at.getTime()),
  );
  const updated = await transaction.authSession.updateMany({
    where: { id: session.id, revokedAt: null, expiresAt: { gt: now } },
    data: {
      accessTokenDigest: digestOpaqueToken(nextAccessToken),
      accessIssuedAt: now,
      accessExpiresAt,
    },
  });
  if (updated.count !== 1) return null;
  await transaction.refreshToken.update({
    where: { id: refresh.id },
    data: { consumedAt: now },
  });
  await transaction.refreshToken.create({
    data: {
      id: randomUUID(),
      sessionId: session.id,
      digest: digestRefreshToken(nextRefreshToken),
      createdAt: now,
    },
  });
  return {
    sessionId: session.id,
    accessToken: nextAccessToken,
    refreshToken: nextRefreshToken,
  };
}
