import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  ACCESS_COOKIE_NAME,
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { digestOpaqueToken } from "./opaque-token.js";
import type { ExperimentalSupervisedClosure } from "./experimental-supervised-closure.js";
import {
  withExperimentalJournalGuard,
  type ExperimentalJournalOptions,
} from "./durable-experimental-closure.js";
import { readAccessToken } from "./recovery-http.js";
import { validCsrf } from "./session-lifecycle-http.js";
import {
  authenticateAccessToken,
  listOwnedActiveSessions,
} from "./session-tokens.js";

type SessionManagementDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  csrfKey: Uint8Array;
  channel: AuthHttpChannel;
  supervisedClosure?: ExperimentalSupervisedClosure;
  journal?: ExperimentalJournalOptions;
};

/** Lists and revokes sessions using only the authenticated account. */
export function createSessionManagementRouter({
  prisma,
  clock,
  csrfKey,
  channel,
  supervisedClosure,
  journal,
}: SessionManagementDependencies) {
  if (csrfKey.byteLength < 32)
    throw new TypeError("CSRF key must have at least 32 bytes");
  const key = Buffer.from(csrfKey);
  const origin = getAuthWebOrigin(channel);
  const router = Router({ caseSensitive: true, strict: true });

  async function run(
    request: Request,
    response: Response,
    operation: "list" | "revoke",
  ) {
    const token = readAccessToken(request, channel.kind);
    if (!token) {
      response.status(401).end();
      return;
    }
    const id =
      operation === "revoke" ? z.uuid().safeParse(request.params.id) : null;
    if (id && !id.success) {
      response.status(400).end();
      return;
    }
    let digest: string;
    try {
      digest = digestOpaqueToken(token);
    } catch {
      response.status(401).end();
      return;
    }
    try {
      // This lookup chooses the account lock only. Authorization is revalidated
      // under the account and session locks before any result is returned.
      const [candidate, duplicate] = await prisma.authSession.findMany({
        where: { accessTokenDigest: digest },
        select: { id: true, userId: true },
        take: 2,
      });
      if (!candidate || duplicate) {
        response.status(401).end();
        return;
      }
      if (!journal || journal.prisma !== prisma) {
        response.status(503).end();
        return;
      }
      const guarded = await withExperimentalJournalGuard({
        ...journal,
        work: async (tx: Prisma.TransactionClient) => {
          const accounts = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM users WHERE id = ${candidate.userId}::uuid FOR UPDATE
        `;
          if (!accounts.length) return { status: "unauthorized" } as const;
          const session = await authenticateAccessToken(tx, token, clock);
          if (
            session?.userId !== candidate.userId ||
            session.sessionId !== candidate.id
          )
            return { status: "unauthorized" } as const;
          if (
            operation === "revoke" &&
            channel.kind === "web" &&
            !validCsrf(request, key, session.sessionId)
          )
            return { status: "csrf-rejected" } as const;

          if (operation === "list") {
            const lockTime = clock();
            await tx.$queryRaw`
            SELECT id FROM auth_sessions
            WHERE user_id = ${session.userId}::uuid AND revoked_at IS NULL
              AND expires_at > ${lockTime}
            FOR SHARE
          `;
            const sessions = await listOwnedActiveSessions(
              tx,
              session.userId,
              clock(),
            );
            if (!(await authenticateAccessToken(tx, token, clock)))
              return { status: "unauthorized" } as const;
            return {
              status: "ok",
              sessions: sessions.map(({ id, deviceLabel, lastActivityAt }) => ({
                id,
                deviceLabel,
                lastActivityAt,
              })),
            } as const;
          }

          if (!id?.success) return { status: "not-found" } as const;
          const [target] = await tx.$queryRaw<
            Array<{
              expires_at: Date;
              revoked_at: Date | null;
              containment_action: string | null;
            }>
          >`
          SELECT expires_at, revoked_at, containment_action FROM auth_sessions
          WHERE id = ${id.data}::uuid AND user_id = ${session.userId}::uuid
          FOR UPDATE
        `;
          if (!target) return { status: "not-found" } as const;
          if (!(await authenticateAccessToken(tx, token, clock)))
            return { status: "unauthorized" } as const;
          const now = clock();
          if (
            target.expires_at <= now ||
            target.revoked_at ||
            target.containment_action
          )
            return { status: "not-found" } as const;
          return {
            status: "authorized",
            sessionId: id.data.toLowerCase(),
            actorUserId: session.userId,
            actorSessionId: session.sessionId,
          } as const;
        },
      });
      if (guarded.status !== "ok") {
        response.status(503).end();
        return;
      }
      const result = guarded.value;
      if (result.status === "csrf-rejected") {
        response.status(403).end();
        return;
      }
      if (result.status === "unauthorized") {
        response.status(401).end();
        return;
      }
      if (result.status === "not-found") {
        response.status(404).end();
        return;
      }
      if (result.status === "ok") {
        sendAuthJson(response, 200, { sessions: result.sessions });
        return;
      }
      if (!supervisedClosure) {
        response.status(503).end();
        return;
      }
      const self = result.sessionId === result.actorSessionId;
      const input = {
        accessToken: token,
        intent: {
          id: randomUUID(),
          action: self ? ("LOGOUT" as const) : ("REMOTE_REVOKE" as const),
          sessionId: result.sessionId,
          actorUserId: result.actorUserId,
          actorSessionId: result.actorSessionId,
          occurredAt: clock().toISOString(),
        },
      };
      const closure = self
        ? await supervisedClosure.logoutCurrent(input)
        : await supervisedClosure.revokeRemote(input);
      if (closure.status !== "committed") {
        response.status(closure.status === "declined" ? 404 : 503).end();
        return;
      }
      if (self && channel.kind === "web") {
        const options = {
          secure: true,
          httpOnly: true,
          sameSite: "strict" as const,
          path: "/",
        };
        response.clearCookie(ACCESS_COOKIE_NAME, options);
        response.clearCookie("__Host-agenda_refresh", options);
      }
      response.status(204).end();
    } catch {
      response.status(503).end();
    }
  }

  router
    .route("/sessions")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), (request, response) => {
      void run(request, response, "list");
    });
  router
    .route("/sessions/:id")
    .options(handleAuthPreflight(origin, "DELETE"))
    .delete(
      protectAuthRequest(origin, "DELETE", "session"),
      (request, response) => {
        void run(request, response, "revoke");
      },
    );
  return router;
}
