import { createHmac, timingSafeEqual } from "node:crypto";
import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { z } from "zod";
import {
  createAuthHttpApp,
  getAuthWebOrigin,
  handleAuthPreflight,
  handleAuthRouterError,
  protectAuthRequest,
  readAccessToken,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { createManualAgendaService } from "./manual-agenda.js";

type Service = ReturnType<typeof createManualAgendaService>;
type Dependencies = Parameters<typeof createManualAgendaService>[0] & {
  transport:
    { kind: "web"; origin: string; csrfKey: Uint8Array } | { kind: "mobile" };
};

const eventPath = "/calendars/:calendarId/events";
const eventItemPath = eventPath + "/:eventId";
const emptyObject = z.strictObject({});
const confirmation = /^[A-Za-z0-9_-]{43}$/;
const revision = /^"([1-9][0-9]{0,9})"$/;
const mutationHeaders = [
  "Content-Type",
  "If-Match",
  "X-Agenda-CSRF",
  "X-Agenda-Conflict-Confirmation",
];

type Result = Awaited<ReturnType<Service[keyof Service]>>;
const errorCodes = {
  invalid: 400,
  unauthorized: 401,
  "not-found": 404,
  "stale-revision": 412,
  "write-unavailable": 503,
  "conflict-changed": 409,
  "invalid-state": 409,
  "not-restorable": 409,
  "privatization-required": 409,
} as const;

function respond(response: Response, result: Result): void {
  switch (result.status) {
    case "ok":
      sendAuthJson(
        response,
        200,
        "events" in result
          ? { events: result.events }
          : { event: result.event },
      );
      break;
    case "created":
      sendAuthJson(response, 201, { event: result.event });
      break;
    case "conflict":
      sendAuthJson(response, 409, result);
      break;
    default:
      sendAuthJson(response, errorCodes[result.status], {
        status: result.status,
      });
  }
}

function singleHeader(
  request: Request,
  name: string,
): string | null | undefined {
  const values = request.headersDistinct[name];
  if (!values) return undefined;
  return values.length === 1 ? values[0] : null;
}

function withAccess(
  channel: AuthHttpChannel["kind"],
  execute: (
    request: Request,
    response: Response,
    accessToken: string,
  ) => Promise<void>,
): RequestHandler {
  return async (request, response) => {
    const accessToken = readAccessToken(request, channel);
    if (!accessToken) {
      response.status(401).end();
      return;
    }
    try {
      await execute(request, response, accessToken);
    } catch {
      response.status(503).end();
    }
  };
}

/** Mount under /api/v1 before body parsing. Each service operation authorizes in PostgreSQL. */
export function createManualAgendaRouter({
  transport,
  ...dependencies
}: Dependencies) {
  const service = createManualAgendaService(dependencies);
  const webOrigin = getAuthWebOrigin(transport);
  const router = Router({ caseSensitive: true, strict: true });
  const csrfKey =
    transport.kind === "web" ? Buffer.from(transport.csrfKey) : null;
  if (csrfKey && csrfKey.length < 32)
    throw new TypeError("CSRF key is too short");
  const csrf = (token: string) =>
    createHmac("sha256", csrfKey!)
      .update("agenda/events/csrf/v1\0")
      .update(token)
      .digest("base64url");
  const verifyCsrf = (request: Request) => {
    const accessToken = readAccessToken(request, "web");
    const proof = singleHeader(request, "x-agenda-csrf");
    return Boolean(
      accessToken &&
      proof &&
      confirmation.test(proof) &&
      timingSafeEqual(Buffer.from(proof), Buffer.from(csrf(accessToken))),
    );
  };

  const reads = { allowQuery: true, requestHeaders: [], exposesCsrf: true };
  const writes = { requestHeaders: mutationHeaders, verifyCsrf };
  router
    .route(eventPath)
    .options((request, response, next) => {
      const isRead = request.get("Access-Control-Request-Method") === "GET";
      handleAuthPreflight(
        webOrigin,
        isRead ? "GET" : "POST",
        isRead ? reads : writes,
      )(request, response, next);
    })
    .get(
      protectAuthRequest(webOrigin, "GET", reads),
      withAccess(transport.kind, async (request, response, token) => {
        const result = await service.search(
          token,
          String(request.params.calendarId),
          request.query,
        );
        if (csrfKey && result.status === "ok")
          response.set("X-Agenda-CSRF", csrf(token));
        respond(response, result);
      }),
    )
    .post(
      protectAuthRequest(webOrigin, "POST", writes),
      readAuthJson,
      withAccess(transport.kind, async (request, response, token) => {
        const proof = singleHeader(request, "x-agenda-conflict-confirmation");
        if (proof !== undefined && (!proof || !confirmation.test(proof))) {
          response.status(400).end();
          return;
        }
        respond(
          response,
          await service.create(
            token,
            String(request.params.calendarId),
            request.body,
            proof ?? undefined,
          ),
        );
      }),
    );

  function mutate(action: "edit" | "delete" | "cancel" | "restore") {
    return withAccess(transport.kind, async (request, response, token) => {
      const version = singleHeader(request, "if-match");
      if (version === undefined) {
        response.status(428).end();
        return;
      }
      const supplied = version && revision.exec(version)?.[1];
      const proof = singleHeader(request, "x-agenda-conflict-confirmation");
      const acceptsProof = action === "edit" || action === "restore";
      if (
        !supplied ||
        (proof !== undefined &&
          (!acceptsProof || !proof || !confirmation.test(proof))) ||
        ((action === "cancel" || action === "restore") &&
          !emptyObject.safeParse(request.body).success)
      ) {
        response.status(400).end();
        return;
      }
      const calendarId = String(request.params.calendarId);
      const target = {
        eventId: request.params.eventId,
        revision: Number(supplied),
      };
      const result =
        action === "edit"
          ? await service.edit(
              token,
              calendarId,
              target,
              request.body,
              proof ?? undefined,
            )
          : action === "restore"
            ? await service.restore(
                token,
                calendarId,
                target,
                proof ?? undefined,
              )
            : await service[action](token, calendarId, target);
      respond(response, result);
    });
  }

  router
    .route(eventItemPath)
    .options((request, response, next) => {
      const method =
        request.get("Access-Control-Request-Method") === "DELETE"
          ? "DELETE"
          : "PATCH";
      handleAuthPreflight(webOrigin, method, writes)(request, response, next);
    })
    .patch(
      protectAuthRequest(webOrigin, "PATCH", writes),
      readAuthJson,
      mutate("edit"),
    )
    .delete(protectAuthRequest(webOrigin, "DELETE", writes), mutate("delete"));

  router
    .route(eventItemPath + "/cancel")
    .options(handleAuthPreflight(webOrigin, "POST", writes))
    .post(
      protectAuthRequest(webOrigin, "POST", writes),
      readAuthJson,
      mutate("cancel"),
    );
  router
    .route(eventItemPath + "/restore")
    .options(handleAuthPreflight(webOrigin, "POST", writes))
    .post(
      protectAuthRequest(webOrigin, "POST", writes),
      readAuthJson,
      mutate("restore"),
    );

  router.use(handleAuthRouterError);
  return router;
}

export function createManualAgendaHttpApp(dependencies: Dependencies) {
  return createAuthHttpApp(createManualAgendaRouter(dependencies), "/api/v1");
}
