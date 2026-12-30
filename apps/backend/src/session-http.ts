import { calendarKey } from "./agenda-cache.js";
import type { PrismaClient } from "@prisma/client";
import {
  Router,
  type CookieOptions,
  type Request,
  type RequestHandler,
} from "express";
import { z } from "zod";
import {
  ACCESS_COOKIE_NAME,
  createAuthHttpApp,
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { rotateSessionTokens } from "./session-refresh.js";
import {
  authenticateAccessToken,
  listOwnedActiveSessions,
  revokeOwnedSession,
} from "./session-tokens.js";
import {
  revokeOtherUserSessions,
  revokeSessionByRefresh,
} from "./session-revocation.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

const REFRESH_COOKIE = "__Host-agenda_refresh";
const tokenPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const uuid = z.uuid().transform((value) => value.toLowerCase());
const emptyBody = z.strictObject({});
const refreshBody = z.strictObject({
  refreshToken: z.string().regex(tokenPattern),
});
const sessionLabel = z.strictObject({
  label: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((value) => !/[\u0000-\u001f\u007f-\u009f]/.test(value))
    .nullable(),
});
const cookieOptions: CookieOptions = {
  secure: true,
  httpOnly: true,
  sameSite: "strict",
  path: "/",
};

export type SessionHttpDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
};

function cookie(request: Request, target: string): string | null {
  let found: string | null = null;
  for (const pair of request.headers.cookie?.split(";") ?? []) {
    const separator = pair.indexOf("=");
    if ((separator < 0 ? pair : pair.slice(0, separator)).trim() !== target)
      continue;
    if (found !== null || separator < 0) return null;
    found = pair.slice(separator + 1);
  }
  return found && tokenPattern.test(found) ? found : null;
}

function accessToken(
  request: Request,
  channel: AuthHttpChannel,
): string | null {
  const headers = request.headersDistinct.authorization;
  if (channel.kind === "web")
    return headers === undefined ? cookie(request, ACCESS_COOKIE_NAME) : null;
  if (headers?.length !== 1) return null;
  const match = /^Bearer ([A-Za-z0-9_-]{42}[AEIMQUYcgkosw048])$/i.exec(
    headers[0],
  );
  return match?.[1] ?? null;
}

function handle(action: RequestHandler): RequestHandler {
  return async (request, response, next) => {
    try {
      await action(request, response, next);
    } catch {
      response.removeHeader("Set-Cookie");
      response.status(503).end();
    }
  };
}

/** Mount under /api/v1/auth before any body parser. */
export function createSessionRouter({
  prisma,
  clock,
  channel,
}: SessionHttpDependencies) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel);
  const post = protectAuthRequest(origin, "POST");
  const get = protectAuthRequest(origin, "GET");

  router
    .route("/refresh")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const parsed =
          channel.kind === "web"
            ? emptyBody.safeParse(request.body)
            : refreshBody.safeParse(request.body);
        if (!parsed.success) {
          response.status(400).end();
          return;
        }
        const token =
          channel.kind === "web"
            ? request.headersDistinct.authorization === undefined
              ? cookie(request, REFRESH_COOKIE)
              : null
            : (parsed.data as z.infer<typeof refreshBody>).refreshToken;
        if (!token) {
          response.status(401).end();
          return;
        }
        // Returning null commits replay revocation; throwing here would undo it.
        const rotated = await prisma.$transaction((tx) =>
          rotateSessionTokens(tx, token, clock),
        );
        if (!rotated) {
          response.status(401).end();
          return;
        }
        if (channel.kind === "mobile") {
          sendAuthJson(response, 200, {
            accessToken: rotated.accessToken,
            refreshToken: rotated.refreshToken,
          });
          return;
        }
        response.cookie(ACCESS_COOKIE_NAME, rotated.accessToken, {
          ...cookieOptions,
          maxAge: 15 * 60_000,
        });
        response.cookie(REFRESH_COOKIE, rotated.refreshToken, {
          ...cookieOptions,
          expires: rotated.expiresAt,
        });
        response.status(204).end();
      }),
    );

  // The refresh credential is accepted only for containment. No access token
  // or session identifier supplied by the caller can change its scope.
  router
    .route("/logout")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const parsed =
          channel.kind === "web"
            ? emptyBody.safeParse(request.body)
            : refreshBody.safeParse(request.body);
        if (!parsed.success) {
          response.status(400).end();
          return;
        }
        const token =
          channel.kind === "web"
            ? request.headersDistinct.authorization === undefined
              ? cookie(request, REFRESH_COOKIE)
              : null
            : (parsed.data as z.infer<typeof refreshBody>).refreshToken;
        if (!token) {
          response.status(401).end();
          return;
        }
        const revoked = await prisma.$transaction((tx) =>
          revokeSessionByRefresh(tx, token, clock),
        );
        if (!revoked) {
          response.status(401).end();
          return;
        }
        if (channel.kind === "web") {
          response.clearCookie(ACCESS_COOKIE_NAME, cookieOptions);
          response.clearCookie(REFRESH_COOKIE, cookieOptions);
        }
        response.status(204).end();
      }),
    );

  router
    .route("/sessions")
    .options(handleAuthPreflight(origin, "GET"))
    .get(
      get,
      handle(async (request, response) => {
        const token = accessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return null;
          const sessions = await listOwnedActiveSessions(
            tx,
            actor.userId,
            clock(),
          );
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId) return null;
          return {
            sessions,
            currentSessionId: actor.sessionId,
            ...(channel.kind === "web" && request.get("X-Agenda-Cache") === "1"
              ? { calendarKey: calendarKey(actor) }
              : {}),
          };
        });
        if (!result) {
          response.status(401).end();
          return;
        }
        sendAuthJson(response, 200, result);
      }),
    );

  router
    .route("/sessions/revoke-others")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        if (!emptyBody.safeParse(request.body).success) {
          response.status(400).end();
          return;
        }
        const token = accessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const revoked = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return false;
          return revokeOtherUserSessions(
            tx,
            actor.userId,
            actor.sessionId,
            clock,
          );
        });
        if (!revoked) {
          response.status(401).end();
          return;
        }
        response.status(204).end();
      }),
    );

  // Explicit user-supplied name for this session only; no device fingerprint.
  router
    .route("/sessions/current/label")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const body = sessionLabel.safeParse(request.body);
        if (!body.success) {
          response.status(400).end();
          return;
        }
        const token = accessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return "unauthorized" as const;
          if (!(await holdRpoWriteAuthority(tx))) return "unavailable" as const;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return "unauthorized" as const;
          await tx.$executeRaw`UPDATE auth_sessions SET device_label = ${body.data.label} WHERE id = ${actor.sessionId}::uuid AND user_id = ${actor.userId}::uuid`;
          const final = await authenticateAccessToken(tx, token, clock);
          // Failure after a write must roll back rather than commit it silently.
          if (!final || final.sessionId !== actor.sessionId)
            throw new Error("Session expired during label update");
          return "updated" as const;
        });
        if (result === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result === "unavailable") {
          response.status(503).end();
          return;
        }
        response.status(204).end();
      }),
    );

  router
    .route("/sessions/:id/revoke")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const id = uuid.safeParse(request.params.id);
        if (!id.success || !emptyBody.safeParse(request.body).success) {
          response.status(400).end();
          return;
        }
        const token = accessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return "unauthorized" as const;
          await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${id.data}::uuid AND user_id = ${actor.userId}::uuid FOR UPDATE`;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return "unauthorized" as const;
          await revokeOwnedSession(tx, actor.userId, id.data, clock());
          return actor.sessionId === id.data
            ? ("self" as const)
            : ("ok" as const);
        });
        if (result === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (channel.kind === "web" && result === "self") {
          response.clearCookie(ACCESS_COOKIE_NAME, cookieOptions);
          response.clearCookie(REFRESH_COOKIE, cookieOptions);
        }
        response.status(204).end();
      }),
    );
  return router;
}

export function createSessionHttpApp(deps: SessionHttpDependencies) {
  return createAuthHttpApp(createSessionRouter(deps));
}
