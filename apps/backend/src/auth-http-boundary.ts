import express, {
  json,
  type ErrorRequestHandler,
  type Request,
  type RequestHandler,
  type Response,
  type Router,
} from "express";

const AUTH_PREFIX = "/api/v1/auth";
const AUTH_JSON_TYPE =
  /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i;
const parseJson = json({
  limit: "32kb",
  inflate: false,
  strict: true,
  verify: (_request, _response, bytes) => {
    if (bytes.length === 0) throw new Error("JSON body is required");
  },
});
const defaultPreflightHeaders = ["Content-Type", "X-Agenda-CSRF"];
const bearerToken = /^Bearer ([A-Za-z0-9_-]{43})$/i;

export const ACCESS_COOKIE_NAME = "__Host-agenda_access";
export type AuthHttpChannel =
  { kind: "web"; origin: string } | { kind: "mobile" };

type AuthHttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

type AuthBoundaryOptions = {
  allowQuery?: boolean;
  requestHeaders?: readonly string[];
  exposesCsrf?: boolean;
  exposesEtag?: boolean;
  verifyCsrf?: (request: Request) => boolean;
};

function accessTokenCookie(header: string | undefined): string | null {
  let token: string | null = null;
  for (const pair of header?.split(";") ?? []) {
    const separator = pair.indexOf("=");
    const name = (separator === -1 ? pair : pair.slice(0, separator)).trim();
    if (name !== ACCESS_COOKIE_NAME) continue;
    if (token !== null || separator === -1) return null;
    token = pair.slice(separator + 1);
  }
  return token;
}

export function readAccessToken(
  request: Request,
  channel: AuthHttpChannel["kind"],
): string | null {
  // Node's normalized headers can discard a duplicate Authorization field.
  const authorization = request.headersDistinct.authorization;
  if (channel === "web") {
    return authorization === undefined
      ? accessTokenCookie(request.headers.cookie)
      : null;
  }
  if (authorization?.length !== 1) return null;
  return bearerToken.exec(authorization[0])?.[1] ?? null;
}

export function getAuthWebOrigin(channel: AuthHttpChannel): string | null {
  if (channel.kind === "mobile") return null;
  const { origin } = channel;
  if (URL.parse(origin)?.origin !== origin || !origin.startsWith("https://")) {
    throw new TypeError("Web origin must be an exact HTTPS origin");
  }
  return origin;
}

function disableCaching(response: Response): void {
  response.set("Cache-Control", "no-store");
  response.removeHeader("ETag");
}

function allowWebOrigin(response: Response, origin: string): void {
  response.set({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
  });
}

export function protectAuthRequest(
  webOrigin: string | null,
  method: AuthHttpMethod,
  boundary: AuthBoundaryOptions | "login" | "session" = {},
): RequestHandler {
  const options = typeof boundary === "string" ? {} : boundary;
  const sessionCsrf = boundary === "session";
  return (request, response, next) => {
    disableCaching(response);
    if (webOrigin !== null) {
      response.vary("Origin");
      if (method === "GET") response.vary("Sec-Fetch-Site");
      const origin = request.get("Origin");
      const sameOriginRead =
        method === "GET" &&
        origin === undefined &&
        (request.headers["sec-fetch-site"] === undefined ||
          request.headers["sec-fetch-site"] === "same-origin");
      if (origin !== webOrigin && !sameOriginRead) {
        response.status(403).end();
        return;
      }
      if (origin !== undefined) {
        allowWebOrigin(response, webOrigin);
        const exposed = [
          ...(options.exposesCsrf ? ["X-Agenda-CSRF"] : []),
          ...(options.exposesEtag ? ["ETag"] : []),
        ];
        if (exposed.length) {
          response.set("Access-Control-Expose-Headers", exposed.join(", "));
        }
      }
      if (
        method !== "GET" &&
        (sessionCsrf
          ? request.headersDistinct["x-agenda-csrf"]?.length !== 1
          : !(options.verifyCsrf
              ? options.verifyCsrf(request)
              : request.get("X-Agenda-CSRF") === "1"))
      ) {
        response.status(403).end();
        return;
      }
    } else if (
      request.headers.cookie !== undefined ||
      request.headers.origin !== undefined ||
      Object.keys(request.headers).some((name) => name.startsWith("sec-fetch-"))
    ) {
      response.status(403).end();
      return;
    }
    if (!options.allowQuery && request.url.includes("?")) {
      response.status(400).end();
      return;
    }
    next();
  };
}

export function handleAuthPreflight(
  webOrigin: string | null,
  method: AuthHttpMethod,
  options: AuthBoundaryOptions = {},
): RequestHandler {
  const allowedHeaders = options.requestHeaders ?? defaultPreflightHeaders;
  const preflightHeaders = new Set(
    allowedHeaders.map((header) => header.toLowerCase()),
  );
  return (request, response) => {
    disableCaching(response);
    response.vary(
      "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
    );
    const requestedHeaders = request.get("Access-Control-Request-Headers");
    if (
      webOrigin === null ||
      request.get("Origin") !== webOrigin ||
      request.get("Access-Control-Request-Method") !== method ||
      requestedHeaders
        ?.split(",")
        .some((name) => !preflightHeaders.has(name.trim().toLowerCase()))
    ) {
      response.status(403).end();
      return;
    }
    if (!options.allowQuery && request.url.includes("?")) {
      response.status(400).end();
      return;
    }
    allowWebOrigin(response, webOrigin);
    response.set({
      "Access-Control-Allow-Methods": method,
      "Access-Control-Allow-Headers": allowedHeaders.join(", "),
    });
    response.status(204).end();
  };
}

export const readAuthJson: RequestHandler = (request, response, next) => {
  if (!AUTH_JSON_TYPE.test(request.get("Content-Type")?.trim() ?? "")) {
    response.status(415).end();
    return;
  }
  if (request.body !== undefined) {
    response.status(400).end();
    return;
  }
  parseJson(request, response, (error?: unknown) => {
    if (error === undefined) {
      next();
      return;
    }
    const status =
      typeof error === "object" && error !== null && "status" in error
        ? error.status
        : null;
    response.status(status === 413 || status === 415 ? status : 400).end();
  });
};

export function sendAuthJson(
  response: Response,
  status: number,
  body: object,
): void {
  // Express send/json can emit an ETag and honor freshness in the parent app.
  response.status(status).type("application/json").end(JSON.stringify(body));
}

export const handleAuthRouterError: ErrorRequestHandler = (
  error: unknown,
  _request,
  response,
  next,
) => {
  // Express identifies error middleware by its four parameters.
  void next;
  if (response.headersSent) {
    response.end();
    return;
  }
  disableCaching(response);
  const malformedParameter =
    error instanceof URIError && "status" in error && error.status === 400;
  response.status(malformedParameter ? 400 : 503).end();
};

export function createAuthHttpApp(router: Router, prefix = AUTH_PREFIX) {
  const app = express();
  app.disable("x-powered-by");
  app.enable("case sensitive routing");
  app.use(prefix, router);
  app.use((_request, response) => {
    disableCaching(response);
    response.status(404).end();
  });
  return app;
}
