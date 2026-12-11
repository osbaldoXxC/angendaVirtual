import { createEventCommentsService } from "./event-comments.js";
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
import { listCalendarContexts } from "./calendar-context.js";
import { createAgendaCatalogService } from "./agenda-catalog.js";

type Service = ReturnType<typeof createManualAgendaService>;
type Dependencies = Parameters<typeof createManualAgendaService>[0] & {
  isCategoryColorAllowed?: (color: string) => boolean;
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
          : "assignments" in result
            ? { assignments: result.assignments }
          : "assignmentId" in result
            ? { assignmentId: result.assignmentId }
          : "occupied" in result
            ? { occupied: result.occupied }
            : "history" in result
              ? { history: result.history }
              : { event: result.event },
      );
      break;
    case "created":
      sendAuthJson(response, 201, { event: result.event });
      break;
    case "conflict":
      sendAuthJson(response, 409, result);
      break;
    case "preview":
      sendAuthJson(response, 200, {
        confirmation: result.confirmation,
        effects: result.effects,
      });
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
  isCategoryColorAllowed = () => false,
  ...dependencies
}: Dependencies) {
  const service = createManualAgendaService(dependencies);
  const comments = createEventCommentsService(dependencies);
  const catalog = createAgendaCatalogService({
    prisma: dependencies.prisma,
    journal: dependencies.journal,
    clock: dependencies.clock,
    isWriteProtected: dependencies.isWriteProtected,
    isCategoryColorAllowed,
  });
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
    .route("/calendar-contexts")
    .options(handleAuthPreflight(webOrigin, "GET", reads))
    .get(
      protectAuthRequest(webOrigin, "GET", reads),
      withAccess(transport.kind, async (_request, response, token) => {
        const contexts = await listCalendarContexts(
          dependencies.prisma,
          token,
          dependencies.clock,
          dependencies.journal,
        );
        if (!contexts) {
          response.status(401).end();
          return;
        }
        if (csrfKey) response.set("X-Agenda-CSRF", csrf(token));
        sendAuthJson(response, 200, { contexts });
      }),
    );
  const catalogPath = "/calendars/:calendarId/catalog/:kind";
  const catalogKind = z.enum(["CATEGORY", "MODALITY"]);
  const catalogBody = z.union([
    z.strictObject({ name: z.string(), color: z.string() }),
    z.strictObject({ name: z.string() }),
  ]);
  const catalogReads = { requestHeaders: [], exposesCsrf: true };
  const revalidatedCatalogReads = {
    allowQuery: true,
    requestHeaders: ["If-None-Match"],
    exposesCsrf: true,
    exposesEtag: true,
  };
  const revalidatedItemReads = { ...revalidatedCatalogReads, allowQuery: false };
  const catalogWrites = {
    requestHeaders: ["Content-Type", "X-Agenda-CSRF"],
    verifyCsrf,
  };
  router
    .route(catalogPath)
    .options((request, response, next) => {
      const method =
        request.get("Access-Control-Request-Method") === "GET" ? "GET" : "POST";
      handleAuthPreflight(
        webOrigin,
        method,
        method === "GET" ? revalidatedCatalogReads : catalogWrites,
      )(request, response, next);
    })
    .get(
      protectAuthRequest(webOrigin, "GET", revalidatedCatalogReads),
      withAccess(transport.kind, async (request, response, token) => {
        const validator = singleHeader(request, "if-none-match");
        if (validator === null) {
          response.status(400).end();
          return;
        }
        const result = await catalog.list(
          token,
          String(request.params.calendarId),
          request.params.kind,
          request.query,
        );
        if (result.status === "ok") {
          if (csrfKey) response.set("X-Agenda-CSRF", csrf(token));
          response.set("ETag", result.etag);
          if (validator === result.etag) {
            response.status(304).end();
            return;
          }
          sendAuthJson(response, 200, { entries: result.entries });
          return;
        }
        const code =
          result.status === "invalid"
            ? 400
            : result.status === "unauthorized"
              ? 401
              : 404;
        sendAuthJson(response, code, { status: result.status });
      }),
    )
    .post(
      protectAuthRequest(webOrigin, "POST", catalogWrites),
      readAuthJson,
      withAccess(transport.kind, async (request, response, token) => {
        const kind = catalogKind.safeParse(request.params.kind);
        const body = catalogBody.safeParse(request.body);
        if (!kind.success || !body.success) {
          response.status(400).end();
          return;
        }
        const result = await catalog.create(
          token,
          String(request.params.calendarId),
          { kind: kind.data, ...body.data },
        );
        if (result.status === "created") {
          sendAuthJson(response, 201, { entry: result.entry });
          return;
        }
        const codes = {
          invalid: 400,
          unauthorized: 401,
          "not-found": 404,
          "write-unavailable": 503,
          "duplicate-name": 409,
          "limit-reached": 409,
        } as const;
        sendAuthJson(response, codes[result.status], { status: result.status });
      }),
    );
  const retirementWrites = {
    requestHeaders: ["Content-Type", "If-Match", "X-Agenda-CSRF"],
    verifyCsrf,
  };
  for (const mode of ["retire", "restore"] as const) {
    router
      .route(catalogPath + "/:entryId/" + mode)
      .options(handleAuthPreflight(webOrigin, "POST", retirementWrites))
      .post(
        protectAuthRequest(webOrigin, "POST", retirementWrites),
        readAuthJson,
        withAccess(transport.kind, async (request, response, token) => {
          const version = singleHeader(request, "if-match");
          if (version === undefined) {
            response.status(428).end();
            return;
          }
          const supplied = version && revision.exec(version)?.[1];
          if (!supplied || !emptyObject.safeParse(request.body).success) {
            response.status(400).end();
            return;
          }
          const result = await catalog.changeRetirement(
            token,
            String(request.params.calendarId),
            String(request.params.entryId),
            request.params.kind,
            Number(supplied),
            mode,
          );
          if (result.status === "ok") {
            sendAuthJson(response, 200, { entry: result.entry });
            return;
          }
          const codes = {
            invalid: 400,
            unauthorized: 401,
            "not-found": 404,
            "stale-revision": 412,
            "invalid-state": 409,
            "active-associations": 409,
            "duplicate-name": 409,
            "limit-reached": 409,
            "write-unavailable": 503,
          } as const;
          sendAuthJson(response, codes[result.status], {
            status: result.status,
          });
        }),
      );
  }
  const renameModalityWrites = {
    requestHeaders: ["Content-Type", "If-Match", "X-Agenda-CSRF"],
    verifyCsrf,
  };
  router
    .route("/calendars/:calendarId/catalog/MODALITY/:entryId")
    .options(handleAuthPreflight(webOrigin, "PATCH", renameModalityWrites))
    .patch(
      protectAuthRequest(webOrigin, "PATCH", renameModalityWrites),
      readAuthJson,
      withAccess(transport.kind, async (request, response, token) => {
        const match = singleHeader(request, "if-match");
        if (match === undefined) {
          response.status(428).end();
          return;
        }
        const parsedRevision = match && revision.exec(match);
        const body = z
          .strictObject({ name: z.string() })
          .safeParse(request.body);
        if (!parsedRevision || !body.success) {
          response.status(400).end();
          return;
        }
        const result = await catalog.renameModality(
          token,
          String(request.params.calendarId),
          String(request.params.entryId),
          { name: body.data.name, revision: Number(parsedRevision[1]) },
        );
        if (result.status === "ok") {
          sendAuthJson(response, 200, { entry: result.entry });
          return;
        }
        const codes = {
          invalid: 400,
          unauthorized: 401,
          "not-found": 404,
          "stale-revision": 412,
          "write-unavailable": 503,
          "duplicate-name": 409,
        } as const;
        sendAuthJson(response, codes[result.status], { status: result.status });
      }),
    );
  router
    .route("/calendars/:calendarId/catalog/CATEGORY/:entryId")
    .options(handleAuthPreflight(webOrigin, "PATCH", renameModalityWrites))
    .patch(
      protectAuthRequest(webOrigin, "PATCH", renameModalityWrites),
      readAuthJson,
      withAccess(transport.kind, async (request, response, token) => {
        const match = singleHeader(request, "if-match");
        if (match === undefined) {
          response.status(428).end();
          return;
        }
        const parsedRevision = match && revision.exec(match);
        const body = z
          .strictObject({ name: z.string() })
          .safeParse(request.body);
        if (!parsedRevision || !body.success) {
          response.status(400).end();
          return;
        }
        const result = await catalog.renameCategory(
          token,
          String(request.params.calendarId),
          String(request.params.entryId),
          { name: body.data.name, revision: Number(parsedRevision[1]) },
        );
        if (result.status === "ok") {
          sendAuthJson(response, 200, { entry: result.entry });
          return;
        }
        const codes = {
          invalid: 400,
          unauthorized: 401,
          "not-found": 404,
          "stale-revision": 412,
          "write-unavailable": 503,
          "duplicate-name": 409,
        } as const;
        sendAuthJson(response, codes[result.status], { status: result.status });
      }),
    );
  router
    .route("/calendars/:calendarId/catalog/CATEGORY/:entryId/color")
    .options(handleAuthPreflight(webOrigin, "PATCH", renameModalityWrites))
    .patch(
      protectAuthRequest(webOrigin, "PATCH", renameModalityWrites),
      readAuthJson,
      withAccess(transport.kind, async (request, response, token) => {
        const match = singleHeader(request, "if-match");
        if (match === undefined) { response.status(428).end(); return; }
        const parsedRevision = match && revision.exec(match);
        const body = z.strictObject({ color: z.string() }).safeParse(request.body);
        if (!parsedRevision || !body.success) { response.status(400).end(); return; }
        const result = await catalog.changeCategoryColor(token, String(request.params.calendarId), String(request.params.entryId), {
          color: body.data.color, revision: Number(parsedRevision[1]),
        });
        if (result.status === "ok") { sendAuthJson(response, 200, { entry: result.entry }); return; }
        const codes = { invalid: 400, unauthorized: 401, "not-found": 404, "stale-revision": 412, "write-unavailable": 503 } as const;
        sendAuthJson(response, codes[result.status], { status: result.status });
      }),
    );
  router
    .route("/calendars/:calendarId/deleted-events")
    .options(handleAuthPreflight(webOrigin, "GET", reads))
    .get(
      protectAuthRequest(webOrigin, "GET", reads),
      withAccess(transport.kind, async (request, response, token) => {
        const result = await service.deleted(
          token,
          String(request.params.calendarId),
          request.query,
        );
        if (csrfKey && result.status === "ok")
          response.set("X-Agenda-CSRF", csrf(token));
        respond(response, result);
      }),
    );

  router
    .route("/calendars/:calendarId/availability")
    .options(handleAuthPreflight(webOrigin, "GET", reads))
    .get(
      protectAuthRequest(webOrigin, "GET", reads),
      withAccess(transport.kind, async (request, response, token) => {
        const result = await service.availability(
          token,
          String(request.params.calendarId),
          request.query,
        );
        if (csrfKey && result.status === "ok")
          response.set("X-Agenda-CSRF", csrf(token));
        respond(response, result);
      }),
    );
  const commentRespond = (response: Response, result: Awaited<ReturnType<typeof comments.execute>>, created = false) => {
    if (result.status === "ok") { sendAuthJson(response, created ? 201 : 200, result); return; }
    const codes = { invalid: 400, unauthorized: 401, "not-found": 404, stale: 412, unavailable: 503 } as const;
    sendAuthJson(response, codes[result.status], { status: result.status });
  };
  router.route(eventItemPath + "/comments")
    .options(handleAuthPreflight(webOrigin, "POST", writes))
    .get(protectAuthRequest(webOrigin, "GET", reads), withAccess(transport.kind, async (request, response, token) => {
      const query = z.strictObject({ page: z.string().regex(/^[1-9][0-9]*$/).optional() }).safeParse(request.query);
      if (!query.success) { response.status(400).end(); return; }
      const result = await comments.execute(token, String(request.params.calendarId), String(request.params.eventId), "list", undefined, undefined, undefined, Number(query.data.page ?? 1));
      if (result.status === "ok" && csrfKey) response.set("X-Agenda-CSRF", csrf(token));
      commentRespond(response, result);
    }))
    .post(protectAuthRequest(webOrigin, "POST", writes), readAuthJson, withAccess(transport.kind, async (request, response, token) => {
      commentRespond(response, await comments.execute(token, String(request.params.calendarId), String(request.params.eventId), "create", undefined, request.body), true);
    }));
  router.route(eventItemPath + "/comments/:commentId")
    .options((request, response, next) => {
      const method = request.get("Access-Control-Request-Method");
      if (method === "PATCH" || method === "DELETE") return handleAuthPreflight(webOrigin, method, writes)(request, response, next);
      response.status(403).end();
    })
    .patch(protectAuthRequest(webOrigin, "PATCH", writes), readAuthJson, withAccess(transport.kind, async (request, response, token) => {
      const header = singleHeader(request, "if-match"); if (header === undefined) { response.status(428).end(); return; }
      const value = header && revision.exec(header)?.[1]; if (!value) { response.status(400).end(); return; }
      commentRespond(response, await comments.execute(token, String(request.params.calendarId), String(request.params.eventId), "edit", String(request.params.commentId), request.body, Number(value)));
    }))
    .delete(protectAuthRequest(webOrigin, "DELETE", writes), withAccess(transport.kind, async (request, response, token) => {
      const header = singleHeader(request, "if-match"); if (header === undefined) { response.status(428).end(); return; }
      const value = header && revision.exec(header)?.[1]; if (!value) { response.status(400).end(); return; }
      commentRespond(response, await comments.execute(token, String(request.params.calendarId), String(request.params.eventId), "delete", String(request.params.commentId), undefined, Number(value)));
    }));
  router
    .route(eventItemPath + "/categories")
    .options(handleAuthPreflight(webOrigin, "PATCH", writes))
    .patch(
      protectAuthRequest(webOrigin, "PATCH", writes),
      readAuthJson,
      withAccess(transport.kind, async (request, response, token) => {
        const version = singleHeader(request, "if-match");
        if (version === undefined) {
          response.status(428).end();
          return;
        }
        const supplied = version && revision.exec(version)?.[1];
        if (!supplied) {
          response.status(400).end();
          return;
        }
        respond(
          response,
          await service.setCategories(
            token,
            String(request.params.calendarId),
            { eventId: request.params.eventId, revision: Number(supplied) },
            request.body,
          ),
        );
      }),
    );
  router
    .route(eventItemPath + "/history")
    .options(handleAuthPreflight(webOrigin, "GET", reads))
    .get(
      protectAuthRequest(webOrigin, "GET", reads),
      withAccess(transport.kind, async (request, response, token) => {
        const result = await service.history(
          token,
          String(request.params.calendarId),
          String(request.params.eventId),
          request.query,
        );
        if (csrfKey && result.status === "ok")
          response.set("X-Agenda-CSRF", csrf(token));
        respond(response, result);
      }),
    );

  router
    .route(eventPath)
    .options((request, response, next) => {
      const isRead = request.get("Access-Control-Request-Method") === "GET";
      handleAuthPreflight(
        webOrigin,
        isRead ? "GET" : "POST",
        isRead ? revalidatedCatalogReads : writes,
      )(request, response, next);
    })
    .get(
      protectAuthRequest(webOrigin, "GET", revalidatedCatalogReads),
      withAccess(transport.kind, async (request, response, token) => {
        const validator = singleHeader(request, "if-none-match");
        if (validator === null) {
          response.status(400).end();
          return;
        }
        const result = await service.search(
          token,
          String(request.params.calendarId),
          request.query,
        );
        if (result.status === "ok") {
          if (csrfKey) response.set("X-Agenda-CSRF", csrf(token));
          response.set("ETag", result.etag);
          if (validator === result.etag) {
            response.status(304).end();
            return;
          }
        }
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

  function mutate(
    action:
      "edit" | "delete" | "cancel" | "restore" | "complete" | "correctHistory",
  ) {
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
        ((action === "cancel" ||
          action === "restore" ||
          action === "complete") &&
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
          : action === "correctHistory"
            ? await service.correctHistory(
                token,
                calendarId,
                target,
                request.body,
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
          : request.get("Access-Control-Request-Method") === "GET"
            ? "GET"
            : "PATCH";
      handleAuthPreflight(
        webOrigin,
        method,
        method === "GET" ? revalidatedItemReads : writes,
      )(request, response, next);
    })
    .get(
      protectAuthRequest(webOrigin, "GET", revalidatedItemReads),
      withAccess(transport.kind, async (request, response, token) => {
        const validator = singleHeader(request, "if-none-match");
        if (validator === null) {
          response.status(400).end();
          return;
        }
        const result = await service.get(
          token,
          String(request.params.calendarId),
          String(request.params.eventId),
        );
        if (result.status === "ok") {
          if (csrfKey) response.set("X-Agenda-CSRF", csrf(token));
          response.set("ETag", result.etag);
          if (validator === result.etag) {
            response.status(304).end();
            return;
          }
        }
        respond(response, result);
      }),
    )
    .patch(
      protectAuthRequest(webOrigin, "PATCH", writes),
      readAuthJson,
      mutate("edit"),
    )
    .delete(protectAuthRequest(webOrigin, "DELETE", writes), mutate("delete"));

  for (const preview of [true, false]) {
    router
      .route(eventItemPath + (preview ? "/privatize/preview" : "/privatize"))
      .options(handleAuthPreflight(webOrigin, "POST", writes))
      .post(
        protectAuthRequest(webOrigin, "POST", writes),
        readAuthJson,
        withAccess(transport.kind, async (request, response, token) => {
          const version = singleHeader(request, "if-match");
          if (version === undefined) {
            response.status(428).end();
            return;
          }
          const supplied = version && revision.exec(version)?.[1];
          const body = preview
            ? emptyObject.safeParse(request.body)
            : z
                .strictObject({ confirmation: z.string().regex(confirmation) })
                .safeParse(request.body);
          if (!supplied || !body.success) {
            response.status(400).end();
            return;
          }
          const calendarId = String(request.params.calendarId);
          const target = {
            eventId: request.params.eventId,
            revision: Number(supplied),
          };
          const result = preview
            ? await service.previewPrivatization(token, calendarId, target)
            : await service.confirmPrivatization(
                token,
                calendarId,
                target,
                (body.data as { confirmation: string }).confirmation,
              );
          respond(response, result);
        }),
      );
  }
  router
    .route(eventItemPath + "/assignments")
    .options((request, response, next) =>
      request.get("Access-Control-Request-Method") === "GET"
        ? handleAuthPreflight(webOrigin, "GET", reads)(request, response, next)
        : handleAuthPreflight(webOrigin, "POST", writes)(request, response, next),
    )
    .get(
      protectAuthRequest(webOrigin, "GET", reads),
      withAccess(transport.kind, async (request, response, token) => {
        const result = await service.listResponsibles(token, request.params.calendarId as string, request.params.eventId as string);
        if (csrfKey && result.status === "ok") response.set("X-Agenda-CSRF", csrf(token));
        respond(response, result);
      }),
    )
    .post(
      protectAuthRequest(webOrigin, "POST", writes),
      readAuthJson,
      withAccess(transport.kind, async (request, response, token) => {
        const version = singleHeader(request, "if-match");
        if (version === undefined) { response.status(428).end(); return; }
        const match = version && revision.exec(version);
        if (!match) { response.status(400).end(); return; }
        respond(response, await service.assignResponsible(token, request.params.calendarId as string,
          { eventId: request.params.eventId, revision: Number(match[1]) }, request.body));
      }),
    );
  router
    .route(eventItemPath + "/complete")
    .options(handleAuthPreflight(webOrigin, "POST", writes))
    .post(
      protectAuthRequest(webOrigin, "POST", writes),
      readAuthJson,
      mutate("complete"),
    );
  router
    .route(eventItemPath + "/historical-correction")
    .options(handleAuthPreflight(webOrigin, "PATCH", writes))
    .patch(
      protectAuthRequest(webOrigin, "PATCH", writes),
      readAuthJson,
      mutate("correctHistory"),
    );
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
