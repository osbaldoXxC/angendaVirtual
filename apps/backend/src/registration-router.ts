import express, {
  Router,
  json,
  type ErrorRequestHandler,
  type RequestHandler,
} from "express";
import { z } from "zod";

const register = z.strictObject({ email: z.string(), password: z.string() });
const resend = z.strictObject({ email: z.string() });
const verify = z.strictObject({ email: z.string(), code: z.string() });

export type RegistrationTransportService = {
  register(input: z.infer<typeof register>): Promise<void>;
  resend(input: z.infer<typeof resend>): Promise<void>;
  verify(input: z.infer<typeof verify>): Promise<boolean>;
};

/** Transport only: domain validation, quotas and credential ownership belong
 * to an approved service. No default service, listener or credential storage. */
export function createRegistrationRouter(
  service: RegistrationTransportService,
) {
  const router = Router();
  router.use((_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });
  router.use(json());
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
    handle(register, (input) => service.register(input), 202),
  );
  router.post(
    "/email/resend",
    handle(resend, (input) => service.resend(input), 202),
  );
  router.post(
    "/email/verify",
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
  app.use("/api/v1/auth", createRegistrationRouter(service));
  return app;
}
