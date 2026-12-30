import {
  createAuthHttpApp,
  type AuthHttpChannel,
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

export type ConnectedLoginHttpDependencies = LoginStartDependencies & {
  channel: AuthHttpChannel;
  admitResend: LoginResendDependencies["admit"];
};

/** Compose LOGIN without opening a listener or supplying permissive defaults.
 * Admission, trusted transport, mail delivery, keys and the clock belong to
 * the deployment and must be provided explicitly. */
export function createConnectedLoginRouter(
  deps: ConnectedLoginHttpDependencies,
) {
  const {
    prisma,
    clock,
    channel,
    provider,
    reserveAdmission,
    admitResend,
    hmacKey,
    issuanceIpKey,
  } = deps;
  // Keep all three services bound to the same key even if the caller later
  // mutates the supplied array.
  const key = Uint8Array.from(hmacKey);
  const start = createLoginStartService({
    prisma,
    clock,
    provider,
    reserveAdmission,
    hmacKey: key,
    issuanceIpKey,
  });
  const resend = createLoginResendService({
    prisma,
    clock,
    provider,
    admit: admitResend,
    hmacKey: key,
  });

  return createLoginRouter({
    channel,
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
        key,
        selectedSessionId,
        clock,
        device,
      ),
  });
}

export function createConnectedLoginHttpApp(
  deps: ConnectedLoginHttpDependencies,
) {
  return createAuthHttpApp(createConnectedLoginRouter(deps));
}
