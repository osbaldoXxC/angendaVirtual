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

type SessionHttpDependencies = {
  channel: AuthHttpChannel;
  login: Omit<LoginHttpDependencies, "channel">;
  recovery: Omit<RecoveryHttpDependencies, "channel">;
};

/** Serves LOGIN and initial recovery through one API origin and channel. */
export function createSessionHttpApp({
  channel,
  login,
  recovery,
}: SessionHttpDependencies) {
  const router = Router({ caseSensitive: true, strict: true });
  router.use(createLoginRouter({ ...login, channel }));
  router.use(createRecoveryRouter({ ...recovery, channel }));
  return createAuthHttpApp(router);
}
