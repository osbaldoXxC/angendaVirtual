import type { PrismaClient } from "@prisma/client";
import { Router, type Request, type Response } from "express";
import { Readable } from "node:stream";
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

const empty = z.strictObject({});
const maxWavBytes = 44 + 60 * 16_000 * 2;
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

  if (channel.kind === "web") {
    const learning = async (request: Request, response: Response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      if (!textRuntime?.learning) {
        response.status(503).end();
        return;
      }
      try {
        const result = await textRuntime.learning.state(
          token,
          request.method === "POST" ? request.body : undefined,
        );
        if (result.status !== "ok") {
          response
            .status(
              result.status === "unauthorized"
                ? 401
                : result.status === "invalid"
                  ? 400
                  : 503,
            )
            .end();
          return;
        }
        sendAuthJson(response, 200, {
          enabled: result.enabled,
          available: result.available,
        });
      } catch {
        response.status(503).end();
      }
    };
    router
      .route("/voice/learning")
      .options((request, response, next) =>
        handleAuthPreflight(
          origin,
          request.get("Access-Control-Request-Method") === "GET"
            ? "GET"
            : "POST",
        )(request, response, next),
      )
      .get(get, learning)
      .post(post, readAuthJson, learning);
  }

  router
    .route("/")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      if (!textRuntime) {
        response.status(503).end();
        return;
      }
      try {
        const result = await textRuntime.submit(token, request.body);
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
    .route(["/history/:ownerId", "/history/recent/:ownerId"])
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
          {
            ownerId: request.params.ownerId,
            after: request.query.after,
            recent: request.path.startsWith("/history/recent/")
              ? "1"
              : undefined,
          },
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
  const voice = textRuntime?.voice;
  if (voice && channel.kind === "web") {
    type Operation = (
      token: string,
      request: Request,
      signal: AbortSignal,
    ) => Promise<{ status: string }>;
    const handle =
      (operation: Operation) =>
      async (request: Request, response: Response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const controller = new AbortController();
        const stop = () => controller.abort();
        response.once("close", stop);
        try {
          const value = await operation(token, request, controller.signal);
          if (controller.signal.aborted) return;
          if (value.status === "unavailable") {
            response.status(503).end();
            return;
          }
          if (value.status === "revoked") {
            response.status(204).end();
            return;
          }
          if (value.status === "media") {
            response.status(415).end();
            return;
          }
          if (value.status === "length") {
            response.status(413).end();
            return;
          }
          sendAuthJson(response, value.status === "invalid" ? 400 : 200, value);
        } catch {
          if (!controller.signal.aborted) response.status(503).end();
        } finally {
          response.removeListener("close", stop);
        }
      };

    router
      .route("/voice/configure")
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle((token, request, signal) =>
          voice.configure(token, request.body, signal),
        ),
      );
    const wav = (confirmation: boolean) =>
      handle(async (token, request, signal) => {
        if (
          request.get("Content-Type") !== "audio/wav" ||
          (request.get("Content-Encoding") ?? "identity") !== "identity"
        )
          return { status: "media" };
        const length = request.get("Content-Length") ?? "";
        if (
          !/^[1-9]\d{0,6}$/.test(length) ||
          Number(length) < 44 ||
          Number(length) > maxWavBytes
        )
          return { status: "length" };
        const revision = Number(request.params.revision);
        if (!Number.isSafeInteger(revision) || revision < 1)
          return { status: "invalid" };
        const open = () =>
          Readable.from(
            (async function* () {
              for await (const chunk of request.iterator({
                destroyOnReturn: false,
              })) {
                for (let offset = 0; offset < chunk.length; offset += 65536)
                  yield chunk.subarray(offset, offset + 65536);
              }
            })(),
            { objectMode: false },
          );
        return confirmation
          ? voice.confirm(
              token,
              request.params.id,
              revision,
              request.params.proposalId,
              open,
              signal,
            )
          : voice.transcribe(token, request.params.id, revision, open, signal);
      });
    router
      .route("/voice/:id/transcribe/:revision")
      .options(handleAuthPreflight(origin, "POST"))
      .post(post, wav(false));
    router
      .route("/voice/:id/live/:turn")
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle((token, request, signal) =>
          voice.stream(
            token,
            request.params.id,
            request.params.turn,
            request.body,
            signal,
          ),
        ),
      );
    router
      .route("/voice/:id/live/:turn/frame")
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle((token, request) =>
          voice.streamControl(
            token,
            request.params.id,
            request.params.turn,
            request.body,
          ),
        ),
      );
    router
      .route("/voice/:id/confirm/:revision/:proposalId")
      .options(handleAuthPreflight(origin, "POST"))
      .post(post, wav(true));
    router
      .route("/voice/:id/prepare")
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle((token, request, signal) =>
          voice.prepare(token, request.params.id, request.body, signal),
        ),
      );
    router
      .route("/voice/:id/correction")
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle((token, request, signal) =>
          voice.contribute(token, request.params.id, request.body, signal),
        ),
      );
    router
      .route("/voice/:id/click")
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle((token, request) =>
          voice.click(token, request.params.id, request.body),
        ),
      );
    router
      .route("/voice/:id/alternative")
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle((token, request) =>
          voice.chooseAlternative(token, request.params.id, request.body),
        ),
      );
    router
      .route("/voice/:id/revoke")
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle(async (token, request) => {
          if (!empty.safeParse(request.body).success)
            return { status: "invalid" };
          await voice.revoke(token, request.params.id);
          return { status: "revoked" };
        }),
      );
  }
  return router;
}
