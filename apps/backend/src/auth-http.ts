import type { PrismaClient } from "@prisma/client";
import express from "express";
import type { AuthHttpChannel } from "./auth-http-boundary.js";
import { completeLoginAndIssueSession } from "./complete-login.js";
import { createLoginRouter } from "./login-http.js";
import {
  createLoginResendService,
  type LoginResendDependencies,
} from "./login-resend.js";
import {
  createLoginStartService,
  type LoginStartDependencies,
} from "./login-start.js";
import { createReauthRouter } from "./reauth-http.js";
import { createRecoveryRouter } from "./recovery-http.js";
import {
  createRecoveryReauthService,
  type RecoveryReauthDependencies,
} from "./recovery-reauth.js";
import { createRegistrationHttpApp } from "./registration-http.js";
import type { RegistrationServiceDependencies } from "./registration-service.js";

const AUTH_PREFIX = "/api/v1/auth";

export type AuthHttpDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
  registration: Omit<
    RegistrationServiceDependencies,
    "prisma" | "clock" | "parseEmail"
  >;
  loginStart: Omit<LoginStartDependencies, "prisma" | "clock">;
  loginResend: Omit<LoginResendDependencies, "prisma" | "clock" | "hmacKey">;
  recoveryReauth: Omit<RecoveryReauthDependencies, "prisma" | "clock">;
};

/** Composes the configured auth services without opening a listener. */
export function createAuthHttpApp({
  prisma,
  clock,
  channel,
  registration,
  loginStart,
  loginResend,
  recoveryReauth,
}: AuthHttpDependencies) {
  const hmacKey = Uint8Array.from(loginStart.hmacKey);
  const { start } = createLoginStartService({
    ...loginStart,
    prisma,
    clock,
    hmacKey,
  });
  const { resend } = createLoginResendService({
    ...loginResend,
    prisma,
    clock,
    hmacKey,
  });
  const reauth = createRecoveryReauthService({
    ...recoveryReauth,
    prisma,
    clock,
  });
  const registrationApp = createRegistrationHttpApp({
    ...registration,
    prisma,
    clock,
  });

  const app = express();
  app.disable("x-powered-by");
  app.enable("case sensitive routing");
  app.use(
    AUTH_PREFIX,
    createLoginRouter({
      start,
      resend,
      channel,
      complete: ({ challengeId, attemptToken, code, selectedSessionId }) =>
        completeLoginAndIssueSession(
          prisma,
          challengeId,
          attemptToken,
          code,
          hmacKey,
          selectedSessionId,
          clock,
        ),
    }),
    createRecoveryRouter({ prisma, clock, channel }),
    createReauthRouter({ service: reauth, channel }),
  );
  // Match before entering registration so its body parser only sees its own POSTs.
  app.post(
    ["/register", "/email/resend", "/email/verify"].map(
      (path) => `${AUTH_PREFIX}${path}`,
    ),
    registrationApp,
  );
  app.use((_request, response) => {
    response.set("Cache-Control", "no-store").status(404).end();
  });
  return app;
}
