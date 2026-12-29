import type { PrismaClient } from "@prisma/client";
import { isIP } from "node:net";
import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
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
import {
  getRecoveryCodeInitializationStatus,
  initializeRecoveryCodeSet,
} from "./recovery-code-store.js";
import type { createPasswordRecoveryService } from "./password-recovery.js";
import { preparePasswordInput } from "./password-input.js";
import { parseRegistrationEmail } from "./registration-email-input.js";
import type { createRecoveryReauthService } from "./recovery-reauth.js";

const initializeInput = z.strictObject({});
const bearerToken = /^Bearer ([A-Za-z0-9_-]{43})$/i;
const uuid = z.uuid().transform((value) => value.toLowerCase());
const startInput = z.strictObject({ password: z.string(), requestId: uuid });
const verifyInput = z.strictObject({
  challengeId: uuid,
  code: z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/),
});
const resendInput = z.strictObject({ challengeId: uuid, requestId: uuid });
const regenerateInput = z.strictObject({
  proof: z.string().regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/),
});

const passwordRecoveryInput = z.strictObject({
  email: z.string().refine((value) => parseRegistrationEmail(value) !== null),
  code: z.string().regex(/^[A-Za-z0-9_-]{32}$/),
  password: z.string().refine((value) => {
    try {
      preparePasswordInput(value).fill(0);
      return true;
    } catch {
      return false;
    }
  }),
});

export type RecoveryHttpDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
  reauth?: ReturnType<typeof createRecoveryReauthService>;
  emailReset?: ReturnType<
    typeof import("./email-password-reset.js").createEmailPasswordReset
  >;
  passwordRecovery?: ReturnType<typeof createPasswordRecoveryService>;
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

function readAccessToken(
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

function handleRecoveryRequest(
  channel: AuthHttpChannel["kind"],
  execute: (
    request: Request,
    response: Response,
    token: string,
  ) => Promise<void>,
): RequestHandler {
  return async (request, response) => {
    const token = readAccessToken(request, channel);
    if (token === null) {
      response.status(401).end();
      return;
    }

    try {
      await execute(request, response, token);
    } catch {
      response.status(503).end();
    }
  };
}

/** Mount under /api/v1/auth before any body parser. */
export function createRecoveryRouter({
  prisma,
  clock,
  channel,
  reauth,
  passwordRecovery,
  emailReset,
}: RecoveryHttpDependencies) {
  const router = Router({ caseSensitive: true, strict: true });
  const webOrigin = getAuthWebOrigin(channel);

  if (emailReset) {
    const email = z
      .string()
      .refine((value) => parseRegistrationEmail(value) !== null);
    const start = z.strictObject({ email });
    const confirm = passwordRecoveryInput.extend({
      code: verifyInput.shape.code,
    });
    for (const action of ["start", "confirm"] as const) {
      router
        .route("/password/reset/" + action)
        .options(handleAuthPreflight(webOrigin, "POST"))
        .post(
          protectAuthRequest(webOrigin, "POST"),
          readAuthJson,
          async (request, response) => {
            const ip = request.socket.remoteAddress;
            if (!ip || !isIP(ip)) {
              response.status(503).end();
              return;
            }
            try {
              if (action === "start") {
                const input = start.safeParse(request.body);
                if (!input.success) {
                  response.status(400).end();
                  return;
                }
                await emailReset.start(input.data.email, ip);
                response.status(202).end();
                return;
              }
              const input = confirm.safeParse(request.body);
              if (!input.success) {
                response.status(400).end();
                return;
              }
              const { email, code, password } = input.data;
              const result = await emailReset.confirm(
                email,
                ip,
                code,
                password,
              );
              response
                .status(
                  result === "changed"
                    ? 204
                    : result === "compromised"
                      ? 422
                      : result === "unavailable"
                        ? 503
                        : 403,
                )
                .end();
            } catch {
              response.status(503).end();
            }
          },
        );
    }
  }

  if (passwordRecovery) {
    router
      .route("/password/recover")
      .options(handleAuthPreflight(webOrigin, "POST"))
      .post(
        protectAuthRequest(webOrigin, "POST"),
        readAuthJson,
        async (request, response) => {
          const input = passwordRecoveryInput.safeParse(request.body);
          if (!input.success) {
            response.status(400).end();
            return;
          }
          const ip = request.socket.remoteAddress;
          if (!ip || !isIP(ip)) {
            response.status(503).end();
            return;
          }
          try {
            await passwordRecovery({ ...input.data, ip });
            response.status(202).end();
          } catch {
            response.status(503).end();
          }
        },
      );
  }

  router
    .route("/recovery-codes/status")
    .options(handleAuthPreflight(webOrigin, "GET"))
    .get(
      protectAuthRequest(webOrigin, "GET"),
      handleRecoveryRequest(channel.kind, async (_request, response, token) => {
        const initialized = await getRecoveryCodeInitializationStatus(
          prisma,
          token,
          clock,
        );
        if (initialized === null) {
          response.status(401).end();
          return;
        }
        sendAuthJson(response, 200, { initialized });
      }),
    );

  router
    .route("/recovery-codes/initialize")
    .options(handleAuthPreflight(webOrigin, "POST"))
    .post(
      protectAuthRequest(webOrigin, "POST"),
      readAuthJson,
      handleRecoveryRequest(channel.kind, async (request, response, token) => {
        // Check the original object's keys before relying on Zod's projection.
        if (
          !initializeInput.safeParse(request.body).success ||
          Object.keys(request.body).length !== 0
        ) {
          response.status(400).end();
          return;
        }

        const result = await initializeRecoveryCodeSet(prisma, token, clock);
        if (result.status !== "issued") {
          response.status(result.status === "unauthorized" ? 401 : 409).end();
          return;
        }
        sendAuthJson(response, 201, { codes: result.codes });
      }),
    );

  if (reauth) {
    const post = protectAuthRequest(webOrigin, "POST");
    const options = handleAuthPreflight(webOrigin, "POST");

    router
      .route("/reauth/start")
      .options(options)
      .post(
        post,
        readAuthJson,
        handleRecoveryRequest(
          channel.kind,
          async (request, response, accessToken) => {
            const input = startInput.safeParse(request.body);
            if (!input.success) {
              response.status(400).end();
              return;
            }
            const ip = request.socket.remoteAddress;
            if (!ip || !isIP(ip)) {
              response.status(503).end();
              return;
            }
            const result = await reauth.start({
              accessToken,
              password: input.data.password,
              requestId: input.data.requestId,
              ip,
            });
            if (!result) {
              response.status(401).end();
              return;
            }
            if ("expired" in result) {
              sendAuthJson(response, 409, { code: "CHALLENGE_EXPIRED" });
              return;
            }
            sendAuthJson(response, 202, result);
          },
        ),
      );

    router
      .route("/reauth/resend")
      .options(options)
      .post(
        post,
        readAuthJson,
        handleRecoveryRequest(
          channel.kind,
          async (request, response, accessToken) => {
            const input = resendInput.safeParse(request.body);
            if (!input.success) {
              response.status(400).end();
              return;
            }
            const ip = request.socket.remoteAddress;
            if (!ip || !isIP(ip)) {
              response.status(503).end();
              return;
            }
            await reauth.resend({ accessToken, ...input.data, ip });
            response.status(202).end();
          },
        ),
      );

    router
      .route("/reauth/verify")
      .options(options)
      .post(
        post,
        readAuthJson,
        handleRecoveryRequest(
          channel.kind,
          async (request, response, accessToken) => {
            const input = verifyInput.safeParse(request.body);
            if (!input.success) {
              response.status(400).end();
              return;
            }
            const result = await reauth.verify({ accessToken, ...input.data });
            if (!result) {
              response.status(401).end();
              return;
            }
            sendAuthJson(response, 200, result);
          },
        ),
      );

    router
      .route("/recovery-codes/regenerate")
      .options(options)
      .post(
        post,
        readAuthJson,
        handleRecoveryRequest(
          channel.kind,
          async (request, response, accessToken) => {
            const input = regenerateInput.safeParse(request.body);
            if (!input.success) {
              response.status(400).end();
              return;
            }
            const codes = await reauth.regenerate({
              accessToken,
              proof: input.data.proof,
            });
            if (!codes) {
              response.status(401).end();
              return;
            }
            sendAuthJson(response, 200, { codes });
          },
        ),
      );
  }
  return router;
}

export function createRecoveryHttpApp(deps: RecoveryHttpDependencies) {
  return createAuthHttpApp(createRecoveryRouter(deps));
}
