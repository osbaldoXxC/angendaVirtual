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
import { acknowledgeOwnAssignment } from "./assignment-acknowledgments.js";
import { completeOwnAssignment } from "./assignment-completion.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

export function createAssignmentRouter({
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
  const acknowledge: RequestHandler = async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    const { id } = request.params;
    if (typeof id !== "string") {
      response.status(400).end();
      return;
    }
    try {
      const result = await acknowledgeOwnAssignment(
        prisma,
        token,
        id,
        request.body,
        clock,
      );
      switch (result.status) {
        case "acknowledged":
          sendAuthJson(response, 200, {
            revision: result.revision,
            acknowledgedAt: result.acknowledgedAt,
          });
          return;
        case "invalid":
          response.status(400).end();
          return;
        case "unauthorized":
          response.status(401).end();
          return;
        case "not-found":
          response.status(404).end();
          return;
        case "version-conflict":
          response.status(412).end();
          return;
        case "unavailable":
          sendAuthJson(response, 503, { code: "ACKNOWLEDGMENT_UNAVAILABLE" });
          return;
      }
    } catch {
      response.status(503).end();
    }
  };
  router
    .route("/:id/acknowledge")
    .options(handleAuthPreflight(origin, "POST"))
    .post(protectAuthRequest(origin, "POST"), readAuthJson, acknowledge);
  router
    .route("/:id/complete")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      protectAuthRequest(origin, "POST"),
      readAuthJson,
      async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const result = await completeOwnAssignment(
            prisma,
            token,
            request.params.id,
            request.body,
            clock,
          );
          switch (result.status) {
            case "completed":
            case "replayed":
              sendAuthJson(response, 200, {
                revision: result.revision,
                completedAt: result.completedAt,
                appointmentCompleted: result.appointmentCompleted,
              });
              return;
            case "invalid":
              response.status(400).end();
              return;
            case "unauthorized":
              response.status(401).end();
              return;
            case "not-found":
              response.status(404).end();
              return;
            case "version-conflict":
              response.status(412).end();
              return;
            case "unavailable":
              sendAuthJson(response, 503, { code: "COMPLETION_UNAVAILABLE" });
              return;
          }
        } catch {
          response.status(503).end();
        }
      },
    );
  return router;
}
