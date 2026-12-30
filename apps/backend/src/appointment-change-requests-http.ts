import { Router, type RequestHandler } from "express";
import { z } from "zod";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
} from "./auth-http-boundary.js";
import {
  readAppointmentAccessToken,
  type TimedAppointmentHttpDependencies,
} from "./timed-appointment-http.js";
import {
  createAppointmentChangeRequest,
  resolveAppointmentChangeRequest,
} from "./appointment-change-requests.js";
import { queryOwnChangeRequests } from "./collaboration-queries.js";

const uuid = z.uuid();
const resolutionBody = z.strictObject({
  reason: z.string().trim().min(1).max(4096).optional(),
});

function handle(action: RequestHandler): RequestHandler {
  return async (request, response, next) => {
    try {
      await action(request, response, next);
    } catch {
      response.status(503).end();
    }
  };
}

/** Mount before general body parsing; approval is deliberately not exposed. */
export function createAppointmentChangeRequestRouter(
  dependencies: TimedAppointmentHttpDependencies,
) {
  const { prisma, clock, channel, verifyRecoverableRpo } = dependencies;
  const origin = getAuthWebOrigin(channel);
  const router = Router({ caseSensitive: true, strict: true });
  const post = protectAuthRequest(origin, "POST");
  const get = protectAuthRequest(origin, "GET");

  const list: RequestHandler = handle(async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    const cursor = request.params.cursor ?? null;
    if (cursor !== null && typeof cursor !== "string") {
      response.status(400).end();
      return;
    }
    const result = await queryOwnChangeRequests(prisma, token, clock, {
      kind: "list",
      cursor,
    });
    if (result.status === "invalid") {
      response.status(400).end();
      return;
    }
    if (result.status === "unauthorized") {
      response.status(401).end();
      return;
    }
    if (result.status !== "ok") {
      response.status(404).end();
      return;
    }
    sendAuthJson(response, 200, {
      items: result.items,
      nextCursor: result.nextCursor,
    });
  });
  // The collection accepts both GET and POST. A single OPTIONS handler must
  // select the requested policy because Express stops at the first match.
  router
    .route("/")
    .options((request, response, next) => {
      const method = request.get("Access-Control-Request-Method");
      return handleAuthPreflight(origin, method === "POST" ? "POST" : "GET")(
        request,
        response,
        next,
      );
    })
    .get(get, list);
  router
    .route("/page/:cursor")
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, list);

  router
    .route("/:id")
    .options(handleAuthPreflight(origin, "GET"))
    .get(
      get,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await queryOwnChangeRequests(prisma, token, clock, {
          kind: "detail",
          id,
        });
        if (result.status === "invalid") {
          response.status(400).end();
          return;
        }
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status !== "ok") {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, result.items[0]);
      }),
    );

  router.route("/").post(
    post,
    readAuthJson,
    handle(async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      const result = await createAppointmentChangeRequest(
        prisma,
        token,
        request.body,
        clock,
        verifyRecoverableRpo,
      );
      switch (result.status) {
        case "created":
        case "replayed":
          sendAuthJson(response, result.status === "created" ? 201 : 200, {
            id: result.requestId,
            expiresAt: result.expiresAt,
          });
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
          response.status(503).end();
          return;
        case "version-conflict":
          response.status(412).end();
          return;
        case "state-conflict":
          sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
          return;
        case "expired":
          sendAuthJson(response, 409, { code: "EXPIRED" });
          return;
        case "idempotency-conflict":
          sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
          return;
        case "resolved":
        case "resolution-replayed":
          response.status(503).end();
          return;
      }
    }),
  );

  for (const action of ["REJECT", "WITHDRAW"] as const) {
    const route = action === "REJECT" ? "/:id/reject" : "/:id/withdraw";
    router
      .route(route)
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle(async (request, response) => {
          const id = uuid.safeParse(request.params.id);
          const body = resolutionBody.safeParse(request.body);
          if (!id.success || !body.success) {
            response.status(400).end();
            return;
          }
          const token = readAppointmentAccessToken(request, channel);
          if (!token) {
            response.status(401).end();
            return;
          }
          const result = await resolveAppointmentChangeRequest(
            prisma,
            token,
            action,
            { requestId: id.data, ...body.data },
            clock,
            verifyRecoverableRpo,
          );
          switch (result.status) {
            case "resolved":
            case "resolution-replayed":
              response.status(204).end();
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
              response.status(503).end();
              return;
            case "version-conflict":
              response.status(412).end();
              return;
            case "state-conflict":
              sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
              return;
            case "expired":
              sendAuthJson(response, 409, { code: "EXPIRED" });
              return;
            case "idempotency-conflict":
              sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
              return;
            case "created":
            case "replayed":
              response.status(503).end();
              return;
          }
        }),
      );
  }
  return router;
}
