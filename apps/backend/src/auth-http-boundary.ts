import { isUtf8 } from "node:buffer";
import { validJsonText, validRouteParameters } from "./request-text.js";
import express, {
  json,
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
    if (!isUtf8(bytes)) throw new Error("Invalid UTF-8");
    if (bytes.length === 0) throw new Error("JSON body is required");
  },
});
const preflightHeaders = new Set([
  "content-type",
  "x-agenda-csrf",
  "if-none-match",
]);

export const ACCESS_COOKIE_NAME = "__Host-agenda_access";
export type AuthHttpChannel =
  { kind: "web"; origin: string } | { kind: "mobile" };

type AuthHttpMethod = "GET" | "POST";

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
): RequestHandler {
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
      if (origin !== undefined) allowWebOrigin(response, webOrigin);
      if (method === "POST" && request.get("X-Agenda-CSRF") !== "1") {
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
    if (request.url.includes("?") || !validRouteParameters(request.params)) {
      response.status(400).end();
      return;
    }
    next();
  };
}

export function handleAuthPreflight(
  webOrigin: string | null,
  method: AuthHttpMethod,
): RequestHandler {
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
    if (request.url.includes("?") || !validRouteParameters(request.params)) {
      response.status(400).end();
      return;
    }
    allowWebOrigin(response, webOrigin);
    response.set({
      "Access-Control-Allow-Methods": method,
      "Access-Control-Allow-Headers":
        "Content-Type, X-Agenda-CSRF, If-None-Match",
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
      if (!validJsonText(request.body)) {
        response.status(400).end();
        return;
      }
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

export function createAuthHttpApp(router: Router) {
  const app = express();
  app.disable("x-powered-by");
  app.enable("case sensitive routing");
  app.use(AUTH_PREFIX, router);
  app.use((_request, response) => {
    disableCaching(response);
    response.status(404).end();
  });
  return app;
}
