import { Router } from "express";
import {
  createAuthHttpApp,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { createLoginRouter, type LoginHttpDependencies } from "./login-http.js";
import {
  createRecoveryRouter,
  type RecoveryHttpDependencies,
} from "./recovery-http.js";
import {
  createSessionRouter,
  type SessionHttpDependencies,
} from "./session-http.js";
import {
  createRegistrationRouter,
  type RegistrationTransportService,
} from "./registration-router.js";

/** Compose the authentication surface without opening a listener. All external
 * dependencies are supplied by the host and the transport channel is shared. */
export function createIdentityHttpApp(deps: {
  channel: AuthHttpChannel;
  login: Omit<LoginHttpDependencies, "channel">;
  recovery: Omit<RecoveryHttpDependencies, "channel">;
  sessions: Omit<SessionHttpDependencies, "channel">;
  registration: RegistrationTransportService;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  router.use(createLoginRouter({ ...deps.login, channel: deps.channel }));
  router.use(createRecoveryRouter({ ...deps.recovery, channel: deps.channel }));
  router.use(createSessionRouter({ ...deps.sessions, channel: deps.channel }));
  // Registration uses its own JSON middleware and therefore follows all routers
  // with strict transport parsers; it must not consume their request bodies.
  router.use(createRegistrationRouter(deps.registration, deps.channel));
  return createAuthHttpApp(router);
}
