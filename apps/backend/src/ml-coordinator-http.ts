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
import {
  admitMlJob,
  cancelMlJob,
  getMlJobStatus,
  type createMlTextRuntime,
} from "./ml-coordinator.js";
import {
  erasePrivateHistory,
  listPrivateHistory,
  readPrivateHistory,
  renamePrivateHistory,
} from "./nlu-history.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

const admission = z.strictObject({
  ownerId: z.uuid(),
  kind: z.enum(["NLU", "STT"]).default("NLU"),
});
const empty = z.strictObject({});
const historyStatus = {
  deleted: 204,
  invalid: 400,
  unauthorized: 401,
  "not-found": 404,
  conflict: 409,
  unavailable: 503,
} as const;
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

/** Mount before body parsers. This router serves authorized queue metadata and private history. */
export function createMlCoordinatorRouter({
  prisma,
  clock,
  channel,
  textRuntime,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
  textRuntime?: ReturnType<typeof createMlTextRuntime>;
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
      try {
        const result = textRuntime
          ? await textRuntime.submit(token, request.body)
          : await admitMlJob(
              prisma,
              token,
              admission.safeParse(request.body).data,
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
    .route("/history/:ownerId")
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await listPrivateHistory(
          prisma,
          token,
          { ownerId: request.params.ownerId, after: request.query.after },
          clock,
        );
        if (result.status === "ok") {
          sendAuthJson(response, 200, {
            conversations: result.conversations,
            nextCursor: result.nextCursor,
          });
          return;
        }
        response.status(historyStatus[result.status]).end();
      } catch {
        response.status(503).end();
      }
    });

  router
    .route("/history/:ownerId/:conversationId")
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await readPrivateHistory(
          prisma,
          token,
          {
            ownerId: request.params.ownerId,
            conversationId: request.params.conversationId,
          },
          clock,
        );
        if (result.status === "ok") {
          sendAuthJson(response, 200, {
            title: result.title,
            revision: result.revision,
            messages: result.messages,
          });
          return;
        }
        response.status(historyStatus[result.status]).end();
      } catch {
        response.status(503).end();
      }
    });

  router
    .route("/history/rename")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await renamePrivateHistory(
          prisma,
          token,
          request.body,
          clock,
        );
        if (result.status === "renamed") {
          sendAuthJson(response, 200, { revision: result.revision });
          return;
        }
        response.status(historyStatus[result.status]).end();
      } catch {
        response.status(503).end();
      }
    });

  router
    .route("/history/delete")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await erasePrivateHistory(
          prisma,
          token,
          request.body,
          clock,
        );
        response.status(historyStatus[result.status]).end();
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
        const id = request.params.id.toLowerCase();
        const result = textRuntime
          ? await textRuntime.poll(token, id)
          : await getMlJobStatus(prisma, token, id, clock);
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
        sendAuthJson(response, 200, result);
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
        const id = request.params.id.toLowerCase();
        const result = textRuntime
          ? await textRuntime.cancel(token, id)
          : await cancelMlJob(prisma, token, id, clock);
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
  const feedback = textRuntime?.feedback;
  if (feedback) {
    router
      .route("/:id/feedback")
      .options(handleAuthPreflight(origin, "POST"))
      .post(post, readAuthJson, async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const { status } = await feedback(
            token,
            request.params.id,
            request.body,
          );
          response
            .status(status === "recorded" ? 204 : historyStatus[status])
            .end();
        } catch {
          response.status(503).end();
        }
      });
  }
  if (textRuntime) {
    router
      .route("/:id/click")
      .options(handleAuthPreflight(origin, "POST"))
      .post(post, readAuthJson, async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const result = await textRuntime.click(
            token,
            request.params.id.toLowerCase(),
            request.body,
          );
          sendAuthJson(response, 200, result);
        } catch {
          response.status(503).end();
        }
      });
  }
  return router;
}
