import { createRecoveryReauthRouter, type RecoveryReauthTransportDependencies } from "./recovery-reauth-http.js";
import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import { Router } from "express";
import {
  createAuthHttpApp,
  getAuthWebOrigin,
  handleAuthPreflight,
  handleAuthRouterError,
  protectAuthRequest,
  readAuthJson,
} from "./auth-http-boundary.js";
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
import { createManualAgendaRouter } from "./manual-agenda-http.js";
import { createRecoveryRouter } from "./recovery-http.js";
import { createSessionLifecycleRouter } from "./session-lifecycle-http.js";
import { createRegistrationRouter } from "./registration-router.js";
import {
  createRegistrationService,
  type RegistrationServiceDependencies,
} from "./registration-service.js";
import { parseRegistrationEmail } from "./registration-email-input.js";

type Dependencies = Parameters<typeof createManualAgendaRouter>[0] & {
  journal?: ExperimentalJournalOptions;
  lifecycle?: { csrfKey: Uint8Array };
  recoveryReauth?: RecoveryReauthTransportDependencies;
  registration?: Omit<
    RegistrationServiceDependencies,
    "prisma" | "clock" | "parseEmail"
  >;
  login: Omit<LoginStartDependencies, "prisma" | "clock"> & {
    admitResend: LoginResendDependencies["admit"];
  };
};

/** Composes LOGIN, initial recovery and agenda on a single API channel. */
export function createAgendaIdentityHttpApp({
  login,
  registration,
  journal,
  lifecycle,
  recoveryReauth,
  ...agenda
}: Dependencies) {
  const { prisma, clock, transport } = agenda;
  const sharedJournal = journal ?? registration?.journal;
  if (registration?.journal && registration.journal !== sharedJournal)
    throw new Error("Identity HTTP requires a single journal authority");
  const { hmacKey, issuanceIpKey, provider, reserveAdmission, admitResend } =
    login;
  const loginStart = createLoginStartService({
    prisma,
    clock,
    journal: sharedJournal,
    hmacKey,
    issuanceIpKey,
    provider,
    reserveAdmission,
  });
  const loginResend = createLoginResendService({
    prisma,
    clock,
    journal: sharedJournal,
    hmacKey,
    provider,
    admit: admitResend,
  });

  const router = Router({ caseSensitive: true, strict: true });
  if (registration) {
    const service = createRegistrationService({
      ...registration,
      journal: sharedJournal,
      prisma,
      clock,
      parseEmail: (email) => {
        const identity = parseRegistrationEmail(email);
        if (!identity) throw new Error("Invalid email");
        return identity;
      },
    });
    const registrationRouter = createRegistrationRouter(service);
    const origin = getAuthWebOrigin(transport);
    const paths = ["/register", "/email/resend", "/email/verify"];
    const registrationBoundary = Router({ caseSensitive: true, strict: true });
    for (const path of paths) {
      registrationBoundary.options(path, handleAuthPreflight(origin, "POST"));
      registrationBoundary.post(
        path,
        protectAuthRequest(origin, "POST"),
        readAuthJson,
      );
    }
    router.use("/auth", registrationBoundary, (request, response, next) => {
      if (!paths.includes(request.path)) {
        next();
        return;
      }
      registrationRouter(request, response, next);
    });
  }
  router.use(
    "/auth",
    createLoginRouter({
      channel: transport,
      start: loginStart.start,
      resend: loginResend.resend,
      complete: ({ challengeId, attemptToken, code, selectedSessionId }) =>
        completeLoginAndIssueSession(
          prisma,
          challengeId,
          attemptToken,
          code,
          hmacKey,
          selectedSessionId,
          clock,
          sharedJournal,
        ),
    }),
    createRecoveryRouter({ prisma, clock, channel: transport, journal: sharedJournal }),
  );
  if (lifecycle) {
    router.use(
      "/auth",
      createSessionLifecycleRouter({
        prisma,
        clock,
        csrfKey: lifecycle.csrfKey,
        isWriteProtected: agenda.isWriteProtected,
        channel: transport,
        journal: sharedJournal,
      }),
    );
  }
  if (recoveryReauth) {
    if (!lifecycle) throw new Error("Recovery reauthentication requires session CSRF");
    router.use("/auth", createRecoveryReauthRouter({
      ...recoveryReauth, prisma, clock, journal: sharedJournal,
      isWriteProtected: agenda.isWriteProtected, channel: transport, csrfKey: lifecycle.csrfKey,
    }));
  }
  router.use(createManualAgendaRouter({ ...agenda, journal: sharedJournal }));
  router.use(handleAuthRouterError);

  return createAuthHttpApp(router, "/api/v1");
}
