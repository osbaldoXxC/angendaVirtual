import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import express, {
  Router,
  json,
  type CookieOptions,
  type RequestHandler,
  type Response,
} from "express";
import { z } from "zod";
import type { LoginCompletionResult } from "./complete-login.js";
import type { createLoginResendService } from "./login-resend.js";
import type { createLoginStartService } from "./login-start.js";
import { generateOpaqueToken } from "./opaque-token.js";
import { preparePasswordInput } from "./password-input.js";
import { parseRegistrationEmail } from "./registration-email-input.js";

const AUTH_PREFIX = "/api/v1/auth";
const LOGIN_JSON_TYPE =
  /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i;
const parseJson = json({ limit: "32kb", inflate: false, strict: true });
const preflightHeaders = new Set(["content-type", "x-agenda-csrf"]);
const sessionCookie: CookieOptions = {
  secure: true,
  httpOnly: true,
  sameSite: "strict",
  path: "/",
};

const uuid = z.uuid().transform((value) => value.toLowerCase());
const loginProof = z.strictObject({
  challengeId: uuid,
  // The final character includes the two zero padding bits of a 32-byte token.
  attemptToken: z.string().regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/),
});
const startInput = z.strictObject({
  email: z.string().refine((value) => parseRegistrationEmail(value) !== null),
  password: z.string().refine((value) => {
    try {
      preparePasswordInput(value).fill(0);
      return true;
    } catch {
      return false;
    }
  }),
});
const resendInput = loginProof.extend({ requestId: uuid });
const verifyInput = loginProof.extend({
  code: z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/),
  selectedSessionId: uuid.optional(),
});

export type LoginHttpDependencies = {
  start: ReturnType<typeof createLoginStartService>["start"];
  resend: ReturnType<typeof createLoginResendService>["resend"];
  complete: (input: {
    challengeId: string;
    attemptToken: string;
    code: string;
    selectedSessionId: string | null;
  }) => Promise<LoginCompletionResult>;
  channel: { kind: "web"; origin: string } | { kind: "mobile" };
};

function allowWebOrigin(response: Response, origin: string): void {
  response.set({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
  });
}

function protectPost(webOrigin: string | null): RequestHandler {
  return (request, response, next) => {
    response.set("Cache-Control", "no-store");
    if (webOrigin !== null) {
      response.vary("Origin");
      if (request.get("Origin") !== webOrigin) {
        response.status(403).end();
        return;
      }
      allowWebOrigin(response, webOrigin);
      if (request.get("X-Agenda-CSRF") !== "1") {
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
    if (request.url.includes("?")) {
      response.status(400).end();
      return;
    }
    next();
  };
}

function handlePreflight(webOrigin: string | null): RequestHandler {
  return (request, response) => {
    response.set("Cache-Control", "no-store");
    response.vary(
      "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
    );
    const requestedHeaders = request.get("Access-Control-Request-Headers");
    if (
      webOrigin === null ||
      request.get("Origin") !== webOrigin ||
      request.get("Access-Control-Request-Method") !== "POST" ||
      requestedHeaders
        ?.split(",")
        .some((name) => !preflightHeaders.has(name.trim().toLowerCase()))
    ) {
      response.status(403).end();
      return;
    }
    if (request.url.includes("?")) {
      response.status(400).end();
      return;
    }
    allowWebOrigin(response, webOrigin);
    response.set({
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type, X-Agenda-CSRF",
    });
    response.status(204).end();
  };
}

const readBody: RequestHandler = (request, response, next) => {
  if (!LOGIN_JSON_TYPE.test(request.get("Content-Type")?.trim() ?? "")) {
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

function handle<T>(
  schema: z.ZodType<T>,
  execute: (input: T, ip: string, response: Response) => Promise<void>,
): RequestHandler {
  return async (request, response) => {
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).end();
      return;
    }
    const ip = request.socket.remoteAddress;
    if (ip === undefined || !isIP(ip)) {
      response.status(503).end();
      return;
    }
    try {
      await execute(parsed.data, ip, response);
    } catch {
      response.removeHeader("Set-Cookie");
      response.status(503).end();
    }
  };
}

function sendJson(response: Response, status: number, body: object): void {
  // Express send/json can emit an ETag and honor freshness in the parent app.
  response.status(status).type("application/json").end(JSON.stringify(body));
}

/** Mount under /api/v1/auth before any body parser. The server chooses the channel. */
export function createLoginRouter({
  start,
  resend,
  complete,
  channel,
}: LoginHttpDependencies) {
  const webOrigin = channel.kind === "web" ? channel.origin : null;
  if (
    webOrigin !== null &&
    (URL.parse(webOrigin)?.origin !== webOrigin ||
      !webOrigin.startsWith("https://"))
  ) {
    throw new TypeError("LOGIN web origin must be an exact HTTPS origin");
  }
  const router = Router({ caseSensitive: true, strict: true });
  const post = protectPost(webOrigin);
  const options = handlePreflight(webOrigin);

  router
    .route("/login")
    .options(options)
    .post(
      post,
      readBody,
      handle(startInput, async (input, ip, response) => {
        const proof = (await start({ ...input, ip })) ?? {
          challengeId: randomUUID(),
          attemptToken: generateOpaqueToken(),
        };
        const { challengeId, attemptToken } = loginProof.parse({
          challengeId: proof.challengeId,
          attemptToken: proof.attemptToken,
        });
        sendJson(response, 202, { challengeId, attemptToken });
      }),
    );

  router
    .route("/login/resend")
    .options(options)
    .post(
      post,
      readBody,
      handle(resendInput, async (input, ip, response) => {
        await resend({ ...input, ip });
        response.status(202).end();
      }),
    );

  router
    .route("/login/verify")
    .options(options)
    .post(
      post,
      readBody,
      handle(verifyInput, async (input, _ip, response) => {
        const result = await complete({
          ...input,
          selectedSessionId: input.selectedSessionId ?? null,
        });
        if (result.status !== "issued") {
          response.status(result.status === "denied" ? 401 : 409).end();
          return;
        }
        const { accessToken, refreshToken } = result;
        if (webOrigin === null) {
          sendJson(response, 200, { accessToken, refreshToken });
          return;
        }
        response.cookie("__Host-agenda_access", accessToken, {
          ...sessionCookie,
          maxAge: 15 * 60_000,
        });
        response.cookie("__Host-agenda_refresh", refreshToken, {
          ...sessionCookie,
          maxAge: 30 * 24 * 60 * 60_000,
        });
        response.status(204).end();
      }),
    );

  return router;
}

export function createLoginHttpApp(deps: LoginHttpDependencies) {
  const app = express();
  app.disable("x-powered-by");
  app.enable("case sensitive routing");
  app.use(AUTH_PREFIX, createLoginRouter(deps));
  app.use((_request, response) => {
    response.set("Cache-Control", "no-store").status(404).end();
  });
  return app;
}
