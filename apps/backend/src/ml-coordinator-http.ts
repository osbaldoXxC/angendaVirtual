import type { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { admitMlJob, cancelMlJob, getMlJobStatus } from "./ml-coordinator.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

const admission = z.strictObject({
  ownerId: z.uuid(),
  kind: z.enum(["NLU", "STT"]).default("NLU"),
});
const empty = z.strictObject({});
const visibleStatuses = new Set([
  "WAITING",
  "RUNNING",
  "CANCEL_REQUESTED",
  "STOP_REQUIRED",
  "CANCELLED",
  "EXPIRED",
  "SUCCEEDED",
  "FAILED",
]);

/** Mount before body parsers. This router only admits metadata; it does not dispatch a model. */
export function createMlCoordinatorRouter({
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
  const post = protectAuthRequest(origin, "POST");
  const get = protectAuthRequest(origin, "GET");

  router
    .route("/")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      const parsed = admission.safeParse(request.body);
      if (!parsed.success) {
        response.status(400).end();
        return;
      }
      try {
        const result = await admitMlJob(
          prisma,
          token,
          { kind: parsed.data.kind, ownerId: parsed.data.ownerId },
          clock,
        );
        switch (result.status) {
          case "admitted":
            sendAuthJson(response, 201, { id: result.jobId });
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
          case "saturated":
            sendAuthJson(response, 429, { code: "QUEUE_SATURATED" });
            return;
          default:
            response.status(503).end();
            return;
        }
      } catch {
        response.status(503).end();
      }
    });

  router
    .route("/:id")
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await getMlJobStatus(
          prisma,
          token,
          request.params.id,
          clock,
        );
        if (result.status === "invalid") {
          response.status(400).end();
          return;
        }
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status === "not-found") {
          response.status(404).end();
          return;
        }
        if (!visibleStatuses.has(result.status)) {
          response.status(503).end();
          return;
        }
        sendAuthJson(response, 200, { status: result.status });
      } catch {
        response.status(503).end();
      }
    });

  router
    .route("/:id/cancel")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      if (!empty.safeParse(request.body).success) {
        response.status(400).end();
        return;
      }
      try {
        const result = await cancelMlJob(
          prisma,
          token,
          request.params.id,
          clock,
        );
        switch (result.status) {
          case "cancelled":
            sendAuthJson(response, 200, { status: "cancelled" });
            return;
          case "cancellation-pending":
            sendAuthJson(response, 202, { status: "cancellation-pending" });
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
          default:
            response.status(503).end();
            return;
        }
      } catch {
        response.status(503).end();
      }
    });
  return router;
}
