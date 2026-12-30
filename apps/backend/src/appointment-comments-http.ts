import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import {
  listAppointmentComments,
  mutateAppointmentComment,
} from "./appointment-comments.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

export function createAppointmentCommentsRouter({
  prisma,
  clock,
  channel,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel),
    get = protectAuthRequest(origin, "GET"),
    post = protectAuthRequest(origin, "POST");
  const authenticate: RequestHandler = async (request, response, next) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    try {
      const actor = await prisma.$transaction((tx) =>
        authenticateAccessToken(tx, token, clock),
      );
      if (!actor) {
        response.status(401).end();
        return;
      }
      next();
    } catch {
      response.status(503).end();
    }
  };
  const list: RequestHandler = async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    const { id } = request.params;
    const cursor = request.params.cursor ?? null;
    if (
      typeof id !== "string" ||
      (cursor !== null && typeof cursor !== "string")
    ) {
      response.status(400).end();
      return;
    }
    try {
      const result = await listAppointmentComments(
        prisma,
        token,
        id,
        cursor,
        clock,
      );
      if (result.status === "invalid") {
        response.status(400).end();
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
      sendAuthJson(response, 200, {
        items: result.items,
        nextCursor: result.nextCursor,
      });
    } catch {
      response.status(503).end();
    }
  };
  // The collection supports both GET and POST; Express uses the first matching
  // OPTIONS route, so choose the preflight policy from the requested method.
  router
    .route("/:id/comments")
    .options((request, response, next) => {
      const method = request.get("Access-Control-Request-Method");
      return handleAuthPreflight(origin, method === "POST" ? "POST" : "GET")(
        request,
        response,
        next,
      );
    })
    .get(get, authenticate, list);
  router
    .route("/:id/comments/page/:cursor")
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, authenticate, list);

  for (const action of ["CREATE", "EDIT", "DELETE"] as const) {
    const path =
      action === "CREATE"
        ? "/:id/comments"
        : action === "EDIT"
          ? "/:id/comments/:commentId/edit"
          : "/:id/comments/:commentId/delete";
    const route = router.route(path);
    if (action !== "CREATE") route.options(handleAuthPreflight(origin, "POST"));
    route.post(post, readAuthJson, authenticate, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      const { id } = request.params;
      const commentId =
        action === "CREATE" || !("commentId" in request.params)
          ? null
          : request.params.commentId;
      if (
        typeof id !== "string" ||
        (action !== "CREATE" && typeof commentId !== "string")
      ) {
        response.status(400).end();
        return;
      }
      try {
        const result = await mutateAppointmentComment(
          prisma,
          token,
          id,
          action,
          commentId,
          request.body,
          clock,
        );
        switch (result.status) {
          case "applied":
          case "replayed":
            sendAuthJson(
              response,
              action === "CREATE" && result.status === "applied" ? 201 : 200,
              { id: result.id, version: result.version },
            );
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "unavailable":
            sendAuthJson(response, 503, { code: "COMMENT_UNAVAILABLE" });
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
        }
      } catch {
        response.status(503).end();
      }
    });
  }
  return router;
}
