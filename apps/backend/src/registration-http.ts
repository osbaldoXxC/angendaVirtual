import { parseRegistrationEmail } from "./registration-email-input.js";
import { createRegistrationApp } from "./registration-router.js";
import {
  createRegistrationService,
  type RegistrationServiceDependencies,
} from "./registration-service.js";

export function createRegistrationHttpApp(
  deps: Omit<RegistrationServiceDependencies, "parseEmail">,
) {
  return createRegistrationApp(
    createRegistrationService({
      ...deps,
      parseEmail: (email) => {
        const identity = parseRegistrationEmail(email);
        if (!identity) throw new Error("Invalid email");
        return identity;
      },
    }),
  );
}
