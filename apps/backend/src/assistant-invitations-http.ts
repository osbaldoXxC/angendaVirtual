import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import {
  createAssistantInvitationService,
  type AssistantInvitationDependencies,
} from "./assistant-invitations.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

const issueBody = z.strictObject({ email: z.string() });
const acceptBody = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/),
});

export type InvitationHttpDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
  delivery?: Omit<AssistantInvitationDependencies, "prisma" | "clock">;
};

function handle(action: RequestHandler): RequestHandler {
  return async (request, response, next) => {
    try {
      await action(request, response, next);
    } catch {
      response.status(503).end();
    }
  };
}

/** Mount under /api/v1/assistant-invitations before any body parser. */
export function createAssistantInvitationRouter({
  prisma,
  clock,
  channel,
  delivery,
}: InvitationHttpDependencies) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel);
  const post = protectAuthRequest(origin, "POST");
  // Missing admission or delivery never enables an imitation mail provider.
  const service =
    delivery &&
    typeof delivery.provider === "function" &&
    typeof delivery.admit === "function"
      ? createAssistantInvitationService({ prisma, clock, ...delivery })
      : null;

  const authenticate: RequestHandler = handle(
    async (request, response, next) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      const actor = await prisma.$transaction((tx) =>
        authenticateAccessToken(tx, token, clock),
      );
      if (!actor) {
        response.status(401).end();
        return;
      }
      if (!service) {
        response.status(503).end();
        return;
      }
      next();
    },
  );

  router
    .route("/")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      authenticate,
      handle(async (request, response) => {
        const body = issueBody.safeParse(request.body);
        if (!body.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token || !service) {
          response.status(503).end();
          return;
        }
        const result = await service.issue(token, body.data.email);
        response
          .status(
            result === "accepted"
              ? 202
              : result === "invalid"
                ? 400
                : result === "unauthorized"
                  ? 401
                  : 503,
          )
          .end();
      }),
    );

  router
    .route("/accept")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      authenticate,
      handle(async (request, response) => {
        const body = acceptBody.safeParse(request.body);
        if (!body.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token || !service) {
          response.status(503).end();
          return;
        }
        const result = await service.accept(token, body.data.token);
        response
          .status(
            result.status === "accepted"
              ? 204
              : result.status === "denied"
                ? 403
                : 503,
          )
          .end();
      }),
    );
  return router;
}
