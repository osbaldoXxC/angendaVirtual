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
  createRegistrationHttpRouter,
  type RegistrationHttpDependencies,
} from "./registration-http.js";
import {
  createSessionLifecycleRouter,
  type SessionLifecycleDependencies,
} from "./session-lifecycle-http.js";
import { createSessionManagementRouter } from "./session-management-http.js";
import type { ExperimentalSupervisedClosure } from "./experimental-supervised-closure.js";
import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";

type SessionHttpDependencies = {
  channel: AuthHttpChannel;
  login: Omit<LoginHttpDependencies, "channel">;
  registration?: RegistrationHttpDependencies;
  recovery: Omit<RecoveryHttpDependencies, "channel">;
  lifecycle?: Omit<SessionLifecycleDependencies, "channel">;
  supervisedClosure?: ExperimentalSupervisedClosure;
  journal?: ExperimentalJournalOptions;
};

/** Serves the identity routes through one API origin and channel. */
export function createSessionHttpApp({
  channel,
  login,
  registration,
  recovery,
  lifecycle,
  supervisedClosure,
  journal,
}: SessionHttpDependencies) {
  const sharedJournal = journal ?? recovery.journal ?? lifecycle?.journal ?? registration?.journal;
  if (
    (recovery.journal !== undefined && recovery.journal !== sharedJournal) ||
    (lifecycle?.journal !== undefined && lifecycle.journal !== sharedJournal) ||
    (registration?.journal !== undefined && registration.journal !== sharedJournal)
  ) {
    throw new Error("Session HTTP requires a single journal authority");
  }

  const router = Router({ caseSensitive: true, strict: true });
  if (registration)
    router.use(createRegistrationHttpRouter({ ...registration, journal: sharedJournal }, channel));
  router.use(createLoginRouter({ ...login, channel }));
  router.use(
    createRecoveryRouter({ ...recovery, channel, journal: sharedJournal }),
  );
  if (lifecycle) {
    router.use(
      createSessionLifecycleRouter({
        ...lifecycle,
        channel,
        journal: sharedJournal,
      }),
    );
    router.use(
      createSessionManagementRouter({
        ...lifecycle,
        channel,
        supervisedClosure,
        journal: sharedJournal,
      }),
    );
  }
  return createAuthHttpApp(router);
}
