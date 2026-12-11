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
import { createAssistantInvitationsRouter } from "./assistant-invitations-http.js";
import { createAssistantInvitationService } from "./assistant-invitations.js";
import { createAssistantLinkRevocationRouter } from "./assistant-link-revocation-http.js";
import type { LinkRevocationEffects } from "./assistant-link-revocation.js";

type Dependencies = Parameters<typeof createManualAgendaRouter>[0] & {
  journal?: ExperimentalJournalOptions;
  lifecycle?: { csrfKey: Uint8Array };
  invitations?: Pick<Parameters<typeof createAssistantInvitationService>[0], "admit" | "deliver">;
  linkRevocationEffects?: LinkRevocationEffects;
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
  invitations,
  linkRevocationEffects,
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
  if (invitations) router.use(createAssistantInvitationsRouter({
    ...invitations, prisma, clock, transport, journal: sharedJournal,
    isWriteProtected: agenda.isWriteProtected,
  }));
  router.use(createAssistantLinkRevocationRouter({
    prisma, clock, transport, journal: sharedJournal,
    isWriteProtected: agenda.isWriteProtected, effects: linkRevocationEffects,
  }));
  router.use(createManualAgendaRouter({ ...agenda, journal: sharedJournal }));
  router.use(handleAuthRouterError);

  return createAuthHttpApp(router, "/api/v1");
}
