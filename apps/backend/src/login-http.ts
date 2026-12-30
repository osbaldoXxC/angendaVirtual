import {
  deliverDevice,
  deviceAttempt,
  enrollment,
  type DeviceEnrollment,
} from "./trusted-device.js";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import {
  Router,
  type CookieOptions,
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
import type { LoginCompletionResult } from "./complete-login.js";
import type { createLoginResendService } from "./login-resend.js";
import type { createLoginStartService } from "./login-start.js";
import { generateOpaqueToken } from "./opaque-token.js";
import { preparePasswordInput } from "./password-input.js";
import { parseRegistrationEmail } from "./registration-email-input.js";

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
  selectedSessionId: uuid.optional(),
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
    device?: DeviceEnrollment;
  }) => Promise<LoginCompletionResult>;
  channel: AuthHttpChannel;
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

/** Mount under /api/v1/auth before any body parser. The server chooses the channel. */
export function createLoginRouter({
  start,
  resend,
  complete,
  channel,
}: LoginHttpDependencies) {
  const webOrigin = getAuthWebOrigin(channel);
  const router = Router({ caseSensitive: true, strict: true });
  const post = protectAuthRequest(webOrigin, "POST");
  const options = handleAuthPreflight(webOrigin, "POST");

  function finish(
    response: Response,
    result: LoginCompletionResult,
    device?: DeviceEnrollment,
  ) {
    if (result.status === "selection-required" && result.sessions) {
      sendAuthJson(response, 409, {
        status: "selection-required",
        sessions: result.sessions,
      });
      return;
    }
    if (result.status !== "issued") {
      response.status(result.status === "denied" ? 401 : 409).end();
      return;
    }
    deliverDevice(response, device);
    const { accessToken, refreshToken } = result;
    if (webOrigin === null) {
      sendAuthJson(response, 200, { accessToken, refreshToken });
      return;
    }
    response.cookie(ACCESS_COOKIE_NAME, accessToken, {
      ...sessionCookie,
      maxAge: 15 * 60_000,
    });
    response.cookie("__Host-agenda_refresh", refreshToken, {
      ...sessionCookie,
      maxAge: 30 * 24 * 60 * 60_000,
    });
    response.status(204).end();
  }
  router
    .route("/login")
    .options(options)
    .post(
      post,
      readAuthJson,
      handle(startInput, async (input, ip, response) => {
        const { selectedSessionId, ...credentials } = input;
        let result: LoginCompletionResult | undefined;
        const attempt = deviceAttempt(
          response,
          webOrigin !== null,
          selectedSessionId ?? null,
          (value) => {
            result = value;
          },
        );
        if (selectedSessionId && !attempt) {
          response.status(401).end();
          return;
        }
        const started = attempt
          ? await start({ ...credentials, ip }, attempt)
          : await start({ ...credentials, ip });
        if (result) {
          finish(response, result, attempt?.device);
          return;
        }
        if (selectedSessionId) {
          response.status(401).end();
          return;
        }
        const proof = started ?? {
          challengeId: randomUUID(),
          attemptToken: generateOpaqueToken(),
        };
        const { challengeId, attemptToken } = loginProof.parse({
          challengeId: proof.challengeId,
          attemptToken: proof.attemptToken,
        });
        sendAuthJson(response, 202, { challengeId, attemptToken });
      }),
    );

  router
    .route("/login/resend")
    .options(options)
    .post(
      post,
      readAuthJson,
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
      readAuthJson,
      handle(verifyInput, async (input, _ip, response) => {
        const device = enrollment(response, webOrigin !== null);
        const result = await complete({
          ...(device ? { device } : {}),
          ...input,
          selectedSessionId: input.selectedSessionId ?? null,
        });
        finish(response, result, device);
      }),
    );

  return router;
}

export function createLoginHttpApp(deps: LoginHttpDependencies) {
  return createAuthHttpApp(createLoginRouter(deps));
}
