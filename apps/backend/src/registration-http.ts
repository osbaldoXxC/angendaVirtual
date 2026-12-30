import { parseRegistrationEmail } from "./registration-email-input.js";
import { createRegistrationApp } from "./registration-router.js";
import type { AuthHttpChannel } from "./auth-http-boundary.js";
import {
  createRegistrationService,
  type RegistrationServiceDependencies,
} from "./registration-service.js";

export function createRegistrationHttpApp(
  deps: Omit<RegistrationServiceDependencies, "parseEmail"> & {
    channel: AuthHttpChannel;
  },
) {
  const { channel, ...serviceDeps } = deps;
  return createRegistrationApp(
    createRegistrationService({
      ...serviceDeps,
      parseEmail: (email) => {
        const identity = parseRegistrationEmail(email);
        if (!identity) throw new Error("Invalid email");
        return identity;
      },
    }),
    channel,
  );
}
