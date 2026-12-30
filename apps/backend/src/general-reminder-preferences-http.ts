import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import {
  getGeneralReminderPreferences,
  replaceGeneralReminderPreferences,
} from "./general-reminder-preferences.js";

/** Mount before generic JSON parsers. */
export function createGeneralReminderPreferencesRouter({
  prisma,
  clock,
  channel,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel);
  const execute =
    (update: boolean): RequestHandler =>
    async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = update
          ? await replaceGeneralReminderPreferences(
              prisma,
              token,
              request.body,
              clock,
            )
          : await getGeneralReminderPreferences(prisma, token, clock);
        switch (result.status) {
          case "ok":
            sendAuthJson(response, 200, { offsetsMs: result.offsetsMs });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "pending-reminders":
            sendAuthJson(response, 409, { code: "PENDING_REMINDERS" });
            return;
          case "too-many":
            sendAuthJson(response, 409, { code: "REMINDER_LIMIT" });
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      } catch {
        response.status(503).end();
      }
    };
  router
    .route("/")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), execute(false));
  router
    .route("/update")
    .options(handleAuthPreflight(origin, "POST"))
    .post(protectAuthRequest(origin, "POST"), readAuthJson, execute(true));
  return router;
}
