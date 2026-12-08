import { createHmac, timingSafeEqual } from "node:crypto";
import { Router, type Request, type Response } from "express";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  ACCESS_COOKIE_NAME,
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { digestRefreshToken } from "./refresh-token.js";
import { rotateSessionTokens } from "./session-refresh.js";
import { recordSessionSecurityEvent } from "./session-security-audit.js";

const refreshCookie = "__Host-agenda_refresh";
const cookieOptions = {
  secure: true,
  httpOnly: true,
  sameSite: "strict" as const,
  path: "/",
};
const emptyBody = z.strictObject({});

export type SessionLifecycleDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  csrfKey: Uint8Array;
  isWriteProtected: (transaction: Prisma.TransactionClient) => Promise<boolean>;
  channel: AuthHttpChannel;
};

function readRefresh(request: Request, channel: AuthHttpChannel["kind"]) {
  const authorization = request.headersDistinct.authorization;
  if (channel === "mobile") {
    if (authorization?.length !== 1) return null;
    return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization[0])?.[1] ?? null;
  }
  if (
    authorization !== undefined ||
    (request.headersDistinct.cookie?.length ?? 0) > 1
  )
    return null;
  const matches = (request.headers.cookie ?? "")
    .split(";")
    .map((pair) => pair.trim())
    .filter((pair) => pair.split("=", 1)[0] === refreshCookie);
  if (matches.length !== 1 || !matches[0]!.startsWith(refreshCookie + "="))
    return null;
  return matches[0]!.slice(refreshCookie.length + 1);
}

type RefreshSession = {
  session_id: string;
  user_id: string;
  consumed_at: Date | null;
  expires_at: Date;
  revoked_at: Date | null;
};

async function lockRefresh(
  tx: Prisma.TransactionClient,
  token: string,
  clock: () => Date,
): Promise<RefreshSession | null> {
  let digest: string;
  try {
    digest = digestRefreshToken(token);
  } catch {
    return null;
  }
  // Keep the same lock order as rotateSessionTokens.
  const [refresh] = await tx.$queryRaw<
    Array<{ session_id: string; consumed_at: Date | null }>
  >`SELECT session_id, consumed_at FROM refresh_tokens WHERE digest = ${digest} FOR UPDATE`;
  if (!refresh) return null;
  const [session] = await tx.$queryRaw<
    Array<{ user_id: string; expires_at: Date; revoked_at: Date | null }>
  >`SELECT user_id, expires_at, revoked_at FROM auth_sessions
    WHERE id = ${refresh.session_id}::uuid FOR UPDATE`;
  if (!session || session.revoked_at || session.expires_at <= clock())
    return null;
  return { ...refresh, ...session };
}

function csrfToken(key: Uint8Array, sessionId: string) {
  return createHmac("sha256", key)
    .update("agenda:session-csrf:v1\0")
    .update(sessionId)
    .digest("base64url");
}

export function validCsrf(
  request: Request,
  key: Uint8Array,
  sessionId: string,
) {
  const value = request.headersDistinct["x-agenda-csrf"]?.[0];
  if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  return timingSafeEqual(
    Buffer.from(value, "ascii"),
    Buffer.from(csrfToken(key, sessionId), "ascii"),
  );
}

class SessionExpired extends Error {}
class ProtectionUnavailable extends Error {}

/** Mount under /api/v1/auth. The caller supplies the protection gate and key. */
export function createSessionLifecycleRouter({
  prisma,
  clock,
  csrfKey,
  isWriteProtected,
  channel,
}: SessionLifecycleDependencies) {
  if (csrfKey.byteLength < 32)
    throw new TypeError("CSRF key must have at least 32 bytes");
  const key = Buffer.from(csrfKey);
  const origin = getAuthWebOrigin(channel);
  const router = Router({ caseSensitive: true, strict: true });
  const post = protectAuthRequest(origin, "POST", "session");

  router
    .route("/csrf")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), async (request, response) => {
      if (channel.kind !== "web") {
        response.status(404).end();
        return;
      }
      const token = readRefresh(request, channel.kind);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await prisma.$transaction(async (tx) => {
          const session = await lockRefresh(tx, token, clock);
          if (!session || session.consumed_at) return null;
          return csrfToken(key, session.session_id);
        });
        if (result === null) {
          response.status(401).end();
          return;
        }
        sendAuthJson(response, 200, { csrfToken: result });
      } catch {
        response.status(503).end();
      }
    });

  for (const action of ["refresh", "logout"] as const) {
    router
      .route(`/${action}`)
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        async (request: Request, response: Response) => {
          if (!emptyBody.safeParse(request.body).success) {
            response.status(400).end();
            return;
          }
          const token = readRefresh(request, channel.kind);
          if (!token) {
            response.status(401).end();
            return;
          }
          try {
            const result = await prisma.$transaction(async (tx) => {
              const session = await lockRefresh(tx, token, clock);
              if (!session) return { status: "unauthorized" } as const;
              if (
                channel.kind === "web" &&
                !validCsrf(request, key, session.session_id)
              )
                return { status: "forbidden" } as const;
              if (session.consumed_at) {
                await rotateSessionTokens(tx, token, clock);
                return { status: "unauthorized" } as const;
              }
              if (action === "logout") {
                const revokedAt = clock();
                if (session.expires_at <= revokedAt)
                  return { status: "unauthorized" } as const;
                await tx.authSession.update({
                  where: { id: session.session_id },
                  data: { revokedAt },
                });
                await recordSessionSecurityEvent(tx, {
                  ownerId: session.user_id,
                  sessionId: session.session_id,
                  actor: {
                    userId: session.user_id,
                    sessionId: session.session_id,
                  },
                  action: "LOGOUT",
                  occurredAt: revokedAt,
                });
                return { status: "logout" } as const;
              }
              if (!(await isWriteProtected(tx)))
                return { status: "unavailable" } as const;
              const rotated = await rotateSessionTokens(tx, token, clock);
              if (!rotated) return { status: "unauthorized" } as const;
              if (!(await isWriteProtected(tx)))
                throw new ProtectionUnavailable();
              const remaining =
                session.expires_at.getTime() - clock().getTime();
              if (remaining <= 0) throw new SessionExpired();
              return { status: "rotated", rotated, remaining } as const;
            });
            if (result.status === "forbidden") {
              response.status(403).end();
              return;
            }
            if (result.status === "unauthorized") {
              response.status(401).end();
              return;
            }
            if (result.status === "unavailable") {
              response.status(503).end();
              return;
            }
            if (result.status === "logout") {
              if (channel.kind === "web") {
                response.clearCookie(ACCESS_COOKIE_NAME, cookieOptions);
                response.clearCookie(refreshCookie, cookieOptions);
              }
              response.status(204).end();
              return;
            }
            if (channel.kind === "mobile") {
              sendAuthJson(response, 200, {
                accessToken: result.rotated.accessToken,
                refreshToken: result.rotated.refreshToken,
              });
              return;
            }
            response.cookie(ACCESS_COOKIE_NAME, result.rotated.accessToken, {
              ...cookieOptions,
              maxAge: Math.min(15 * 60_000, result.remaining),
            });
            response.cookie(refreshCookie, result.rotated.refreshToken, {
              ...cookieOptions,
              maxAge: result.remaining,
            });
            response.status(204).end();
          } catch (error) {
            response.status(error instanceof SessionExpired ? 401 : 503).end();
          }
        },
      );
  }
  return router;
}
