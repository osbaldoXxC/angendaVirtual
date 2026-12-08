import express, {
  Router,
  json,
  type ErrorRequestHandler,
  type RequestHandler,
} from "express";
import { z } from "zod";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { parseRegistrationEmail } from "./registration-email-input.js";
import { preparePasswordInput } from "./password-input.js";

const email = z.string().transform((value, context) => {
  const identity = parseRegistrationEmail(value);
  if (!identity) {
    context.addIssue({ code: "custom", message: "Invalid email" });
    return z.NEVER;
  }
  return `${identity.localPart}@${identity.domainAscii}`;
});
const register = z.strictObject({ email });
const resend = z.strictObject({ email });
const password = z.string().refine((value) => {
  try {
    const bytes = preparePasswordInput(value);
    bytes.fill(0);
    return true;
  } catch {
    return false;
  }
});
const verify = z.strictObject({
  email,
  code: z.string().regex(/^[A-Z2-9]{8}$/),
  password,
});

export type RegistrationTransportService = {
  register(input: z.infer<typeof register>): Promise<void>;
  resend(input: z.infer<typeof resend>): Promise<void>;
  verify(input: z.infer<typeof verify>): Promise<boolean>;
};

/** Transport only: domain validation, quotas and credential ownership belong
 * to an approved service. No default service, listener or credential storage. */
export function createRegistrationRouter(
  service: RegistrationTransportService,
  channel?: AuthHttpChannel,
) {
  const router = Router();
  const readRegistrationJson = json();
  const setNoStore: RequestHandler = (_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  };
  const webOrigin = channel && getAuthWebOrigin(channel);
  const protect =
    webOrigin === undefined
      ? setNoStore
      : protectAuthRequest(webOrigin, "POST");
  if (webOrigin !== undefined) {
    router.options(
      ["/register", "/email/resend", "/email/verify"],
      handleAuthPreflight(webOrigin, "POST"),
    );
  }

  function handle<T>(
    schema: z.ZodType<T>,
    execute: (input: T) => Promise<void | boolean>,
    success: number,
  ): RequestHandler {
    return async (request, response, next) => {
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        response.status(400).end();
        return;
      }
      try {
        const result = await execute(parsed.data);
        response
          .status(success === 204 && result !== true ? 400 : success)
          .end();
      } catch (error) {
        next(error);
      }
    };
  }
  router.post(
    "/register",
    protect,
    readRegistrationJson,
    handle(register, (input) => service.register(input), 202),
  );
  router.post(
    "/email/resend",
    protect,
    readRegistrationJson,
    handle(resend, (input) => service.resend(input), 202),
  );
  router.post(
    "/email/verify",
    protect,
    readRegistrationJson,
    handle(verify, (input) => service.verify(input), 204),
  );
  const errors: ErrorRequestHandler = (
    error: unknown,
    _request,
    response,
    _next,
  ) => {
    void _next; // Express identifies error handlers by their four arguments.
    const type =
      error && typeof error === "object" && "type" in error ? error.type : null;
    response
      .status(
        type === "entity.too.large"
          ? 413
          : type === "entity.parse.failed"
            ? 400
            : 503,
      )
      .end();
  };
  router.use(errors);
  return router;
}

export function createRegistrationApp(service: RegistrationTransportService) {
  const app = express();
  app.disable("x-powered-by");
  app.use(
    "/api/v1/auth",
    createRegistrationRouter(service),
    (_request, response, next) => {
      response.set("Cache-Control", "no-store");
      next();
    },
  );
  return app;
}
