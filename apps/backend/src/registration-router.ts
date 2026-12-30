import {
  deliverDevice,
  enrollment,
  type DeviceEnrollment,
} from "./trusted-device.js";
import express, {
  Router,
  type ErrorRequestHandler,
  type RequestHandler,
} from "express";
import { z } from "zod";
import { isIP } from "node:net";
import { parseRegistrationEmail } from "./registration-email-input.js";
import { preparePasswordInput } from "./password-input.js";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";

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
  register(input: z.infer<typeof register> & { ip: string }): Promise<void>;
  resend(input: z.infer<typeof resend> & { ip: string }): Promise<void>;
  verify(
    input: z.infer<typeof verify> & { ip: string; device?: DeviceEnrollment },
  ): Promise<boolean>;
};

/** Transport only: domain validation, quotas and credential ownership belong
 * to an approved service. No default service, listener or credential storage. */
export function createRegistrationRouter(
  service: RegistrationTransportService,
  channel: AuthHttpChannel,
) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel);
  const post = protectAuthRequest(origin, "POST");
  router.use((_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });
  function handle<T>(
    schema: z.ZodType<T>,
    execute: (
      input: T,
      ip: string,
      device?: DeviceEnrollment,
    ) => Promise<void | boolean>,
    success: number,
  ): RequestHandler {
    return async (request, response, next) => {
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        response.status(400).end();
        return;
      }
      const ip = request.socket.remoteAddress;
      if (!ip || !isIP(ip)) {
        response.status(503).end();
        return;
      }
      try {
        const device =
          success === 204 ? enrollment(response, origin !== null) : undefined;
        const result = await execute(parsed.data, ip, device);
        if (result === true) deliverDevice(response, device);
        response
          .status(success === 204 && result !== true ? 400 : success)
          .end();
      } catch (error) {
        next(error);
      }
    };
  }
  router
    .route("/register")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(register, (input, ip) => service.register({ ...input, ip }), 202),
    );
  router
    .route("/email/resend")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(resend, (input, ip) => service.resend({ ...input, ip }), 202),
    );
  router
    .route("/email/verify")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(
        verify,
        (input, ip, device) =>
          service.verify({ ...input, ip, ...(device ? { device } : {}) }),
        204,
      ),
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

export function createRegistrationApp(
  service: RegistrationTransportService,
  channel: AuthHttpChannel,
) {
  const app = express();
  app.disable("x-powered-by");
  app.use("/api/v1/auth", createRegistrationRouter(service, channel));
  return app;
}
