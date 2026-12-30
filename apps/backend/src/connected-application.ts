import { createEmailPasswordReset } from "./email-password-reset.js";
import type { PrismaClient } from "@prisma/client";
import { createApplicationHttpApp } from "./application-http.js";
import type { AuthHttpChannel } from "./auth-http-boundary.js";
import { completeLoginAndIssueSession } from "./complete-login.js";
import {
  createLoginStartService,
  type LoginStartDependencies,
} from "./login-start.js";
import {
  createLoginResendService,
  type LoginResendDependencies,
} from "./login-resend.js";
import {
  createRecoveryReauthService,
  type RecoveryReauthDependencies,
} from "./recovery-reauth.js";
import {
  createRegistrationService,
  type RegistrationServiceDependencies,
} from "./registration-service.js";
import { parseRegistrationEmail } from "./registration-email-input.js";
import type { InvitationHttpDependencies } from "./assistant-invitations-http.js";
import { createResendIdentityMail } from "./resend-identity-mail.js";
import {
  createIdentityAdmission,
  type IdentityAdmissionPolicies,
} from "./identity-admission.js";
import {
  createApprovalChallengeService,
  type ApprovalChallengeDependencies,
} from "./approval-challenges.js";
import { applyApprovedTextChange } from "./approval-text-mutation.js";
import {
  createApprovalAdmission,
  type ApprovalAdmissionPolicies,
} from "./approval-admission.js";

/** Infrastructure is supplied by the host; missing providers are never replaced
 * by permissive defaults or fake delivery. Both clients use the same database,
 * while the channel (and its transport protections) is chosen by the host. */
export type ConnectedApplicationDependencies = {
  passwordReset?: {
    admit: import("./email-password-reset.js").ResetAdmission;
    provider?: RecoveryReauthDependencies["provider"];
  };
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
  login: Omit<LoginStartDependencies, "prisma" | "clock"> & {
    admitResend: LoginResendDependencies["admit"];
  };
  registration: Omit<
    RegistrationServiceDependencies,
    "prisma" | "clock" | "parseEmail"
  >;
  recovery: Omit<RecoveryReauthDependencies, "prisma" | "clock">;
  invitationDelivery?: InvitationHttpDependencies["delivery"];
  pushDevices?: { encryptionKey: Uint8Array; digestKey: Uint8Array };
  approval?: Omit<ApprovalChallengeDependencies, "prisma" | "clock" | "apply">;
  mlTextRuntime?: Parameters<
    typeof createApplicationHttpApp
  >[0]["mlTextRuntime"];
};

/** Creates the connected HTTP application only; it does not open a port,
 * connect PostgreSQL, execute migrations, or enable writes without RPO proof. */
export function createConnectedApplication(
  deps: ConnectedApplicationDependencies,
) {
  const {
    prisma,
    clock,
    channel,
    registration,
    recovery,
    invitationDelivery,
    pushDevices,
    approval,
    mlTextRuntime,
  } = deps;
  if (
    approval &&
    (typeof approval.admit !== "function" ||
      typeof approval.provider !== "function")
  )
    throw new TypeError("Complete APPROVAL configuration required");
  const { admitResend, ...loginConfig } = deps.login;
  const loginKey = Uint8Array.from(loginConfig.hmacKey);
  const start = createLoginStartService({
    ...loginConfig,
    hmacKey: loginKey,
    prisma,
    clock,
  });
  const resend = createLoginResendService({
    prisma,
    clock,
    hmacKey: loginKey,
    provider: loginConfig.provider,
    admit: admitResend,
  });
  const registrationService = createRegistrationService({
    ...registration,
    prisma,
    clock,
    parseEmail: (input) => {
      const parsed = parseRegistrationEmail(input);
      if (!parsed) throw new TypeError("Invalid email");
      return parsed;
    },
  });
  const reauth = createRecoveryReauthService({ ...recovery, prisma, clock });
  return createApplicationHttpApp({
    identity: {
      channel,
      login: {
        start: start.start,
        resend: resend.resend,
        complete: ({
          challengeId,
          attemptToken,
          code,
          selectedSessionId,
          device,
        }) =>
          completeLoginAndIssueSession(
            prisma,
            challengeId,
            attemptToken,
            code,
            loginKey,
            selectedSessionId,
            clock,
            device,
          ),
      },
      recovery: {
        prisma,
        clock,
        reauth,
        emailReset: deps.passwordReset
          ? createEmailPasswordReset({
              prisma,
              clock,
              readVerifiedRange: registration.readVerifiedRange,
              hmacKey: recovery.hmacKey,
              provider: deps.passwordReset.provider ?? recovery.provider,
              admit: deps.passwordReset.admit,
            })
          : undefined,
      },
      sessions: { prisma, clock },
      registration: registrationService,
    },
    appointments: { prisma, clock },
    invitationDelivery,
    pushDevices,
    mlTextRuntime,
    approval: approval
      ? createApprovalChallengeService({
          ...approval,
          prisma,
          clock,
          apply: applyApprovedTextChange,
        })
      : undefined,
  });
}

/** Host-side composition for the approved identity-mail provider. The host
 * still supplies durable admission, keys, verified corpus, and sender/domain. */
export function createResendConnectedApplication(
  deps: Omit<
    ConnectedApplicationDependencies,
    "login" | "registration" | "recovery" | "invitationDelivery" | "approval"
  > & {
    login: Omit<ConnectedApplicationDependencies["login"], "provider">;
    registration: Omit<
      ConnectedApplicationDependencies["registration"],
      "provider"
    >;
    recovery: Omit<ConnectedApplicationDependencies["recovery"], "provider">;
    invitation?: Omit<
      NonNullable<ConnectedApplicationDependencies["invitationDelivery"]>,
      "provider"
    >;
    approval?: Omit<
      NonNullable<ConnectedApplicationDependencies["approval"]>,
      "provider"
    >;
    resend: { apiKey: string; from: string };
  },
) {
  const {
    resend,
    login,
    registration,
    recovery,
    invitation,
    approval,
    ...base
  } = deps;
  const mail = createResendIdentityMail({ ...resend, clock: base.clock });
  return createConnectedApplication({
    ...base,
    login: { ...login, provider: mail.login },
    registration: { ...registration, provider: mail.registration },
    recovery: { ...recovery, provider: mail.recovery },
    passwordReset: base.passwordReset
      ? { ...base.passwordReset, provider: mail.passwordReset }
      : undefined,
    invitationDelivery: invitation
      ? { ...invitation, provider: mail.invitation }
      : undefined,
    approval: approval ? { ...approval, provider: mail.approval } : undefined,
  });
}

/** Deployment must provide the extra anti-abuse limits explicitly; these
 * limits do not replace the LOGIN issuance and resend quotas in the domain. */
export function createResendPostgresAdmissionApplication(
  deps: Omit<
    ConnectedApplicationDependencies,
    "login" | "registration" | "recovery" | "invitationDelivery" | "approval"
  > & {
    login: Omit<
      ConnectedApplicationDependencies["login"],
      "provider" | "reserveAdmission" | "admitResend"
    >;
    registration: Omit<
      ConnectedApplicationDependencies["registration"],
      "provider" | "admit"
    >;
    recovery: Omit<
      ConnectedApplicationDependencies["recovery"],
      "provider" | "admit"
    >;
    invitation?: Omit<
      NonNullable<ConnectedApplicationDependencies["invitationDelivery"]>,
      "provider" | "admit"
    >;
    approval?: { hmacKey: Uint8Array; policies: ApprovalAdmissionPolicies };
    resend: { apiKey: string; from: string };
    admission: { hmacKey: Uint8Array; policies: IdentityAdmissionPolicies };
  },
) {
  const {
    admission,
    login,
    recovery,
    registration,
    invitation,
    approval,
    ...base
  } = deps;
  const gate = createIdentityAdmission({ prisma: base.prisma, ...admission });
  const approvalGate = approval
    ? createApprovalAdmission({
        prisma: base.prisma,
        hmacKey: admission.hmacKey,
        policies: approval.policies,
      })
    : undefined;
  return createResendConnectedApplication({
    ...base,
    login: {
      ...login,
      reserveAdmission: gate.reserveLogin,
      admitResend: gate.admitLoginResend,
    },
    registration: { ...registration, admit: gate.admitRegistration },
    invitation: invitation
      ? { ...invitation, admit: gate.admitInvitation }
      : undefined,
    recovery: { ...recovery, admit: gate.admitRecovery },
    passwordReset: { admit: gate.admitPasswordReset },
    approval:
      approval && approvalGate
        ? { hmacKey: approval.hmacKey, admit: approvalGate }
        : undefined,
  });
}
