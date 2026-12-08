import type { AuthHttpChannel } from "./auth-http-boundary.js";
import { parseRegistrationEmail } from "./registration-email-input.js";
import {
  createRegistrationApp,
  createRegistrationRouter,
} from "./registration-router.js";
import {
  createRegistrationService,
  type RegistrationServiceDependencies,
} from "./registration-service.js";

export type RegistrationHttpDependencies = Omit<
  RegistrationServiceDependencies,
  "parseEmail"
>;

function createRegistrationHttpService(deps: RegistrationHttpDependencies) {
  return createRegistrationService({
    ...deps,
    parseEmail: (email) => {
      const identity = parseRegistrationEmail(email);
      if (!identity) throw new Error("Invalid email");
      return identity;
    },
  });
}

export function createRegistrationHttpApp(deps: RegistrationHttpDependencies) {
  return createRegistrationApp(createRegistrationHttpService(deps));
}

export function createRegistrationHttpRouter(
  deps: RegistrationHttpDependencies,
  channel?: AuthHttpChannel,
) {
  return createRegistrationRouter(createRegistrationHttpService(deps), channel);
}
