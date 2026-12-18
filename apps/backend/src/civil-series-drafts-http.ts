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
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import {
  discardCivilSeriesDraft,
  editCivilSeriesDraft,
  listCivilSeriesDrafts,
  readCivilSeriesDraft,
  saveCivilSeriesDraft,
} from "./civil-series-drafts.js";
import { inspectCivilSeriesDraft } from "./civil-series-inspection.js";
import { projectCivilSeriesWindow } from "./civil-series-projection.js";

import { operateCivilSeries } from "./civil-series-operations.js";

/** Activation and changes are available only in the explicitly composed local lab. */
export function createCivilSeriesDraftRouter({
  prisma,
  clock,
  channel,
  localSeries = false,
}: {
  localSeries?: boolean;
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel),
    post = protectAuthRequest(origin, "POST"),
    get = protectAuthRequest(origin, "GET");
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
        const result = await saveCivilSeriesDraft(
          prisma,
          token,
          request.body,
          clock,
        );
        if (result.status === "created" || result.status === "replayed") {
          sendAuthJson(response, result.status === "created" ? 201 : 200, {
            id: result.id,
            state: "DRAFT",
          });
          return;
        }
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
        if (result.status === "idempotency-conflict") {
          response.status(409).end();
          return;
        }
        response.status(503).end();
      } catch {
        response.status(503).end();
      }
    });
  router
    .route(["/list", "/list/:cursor"])
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      const query = z
        .strictObject({ cursor: z.uuid().optional() })
        .safeParse(request.params);
      if (!query.success) {
        response.status(400).end();
        return;
      }
      try {
        const result = await listCivilSeriesDrafts(
          prisma,
          token,
          query.data.cursor,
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
        sendAuthJson(response, 200, {
          items: result.items,
          nextCursor: result.nextCursor,
        });
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/:id/edit")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await editCivilSeriesDraft(
          prisma,
          token,
          request.params.id,
          request.body,
          clock,
        );
        if (result.status === "updated" || result.status === "replayed") {
          sendAuthJson(response, 200, {
            version: result.version,
            state: "DRAFT",
          });
          return;
        }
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
        if (
          result.status === "version-conflict" ||
          result.status === "idempotency-conflict"
        ) {
          sendAuthJson(response, 409, {
            code:
              result.status === "version-conflict"
                ? "VERSION_CONFLICT"
                : "IDEMPOTENCY_CONFLICT",
          });
          return;
        }
        response.status(503).end();
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/:id/discard")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await discardCivilSeriesDraft(
          prisma,
          token,
          request.params.id,
          request.body,
          clock,
        );
        if (result.status === "discarded") {
          response.status(204).end();
          return;
        }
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
        if (
          result.status === "idempotency-conflict" ||
          result.status === "version-conflict"
        ) {
          response.status(409).end();
          return;
        }
        response.status(503).end();
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/:id/inspection")
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await inspectCivilSeriesDraft(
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
        sendAuthJson(response, 200, result.inspection);
      } catch {
        response.status(503).end();
      }
    });
  // Projection only; it neither creates occurrences nor confirms activation.
  router
    .route("/:id/window")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const draft = await readCivilSeriesDraft(
          prisma,
          token,
          request.params.id,
          clock,
        );
        if (draft.status === "invalid") {
          response.status(400).end();
          return;
        }
        if (draft.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (draft.status === "not-found") {
          response.status(404).end();
          return;
        }
        const result = projectCivilSeriesWindow(
          draft.draft.template,
          draft.draft.rule,
          request.body,
        );
        if (result.status === "invalid") {
          response.status(400).end();
          return;
        }
        if (result.status === "unrepresentable") {
          sendAuthJson(response, 422, { code: "CIVIL_DATE_OUT_OF_RANGE" });
          return;
        }
        sendAuthJson(response, 200, {
          occurrences: result.occurrences,
          nextOrdinal: result.nextOrdinal,
          version: draft.draft.version,
          state: "DRAFT",
        });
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
        const result = await readCivilSeriesDraft(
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
        sendAuthJson(response, 200, result.draft);
      } catch {
        response.status(503).end();
      }
    });
  if (localSeries)
    router
      .route("/:id/series")
      .options(handleAuthPreflight(origin, "POST"))
      .post(post, readAuthJson, async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const result = await operateCivilSeries(
            prisma,
            token,
            request.params.id,
            request.body,
            clock,
          );
          switch (result.status) {
            case "overlap":
              sendAuthJson(response, 409, {
                code: "SERIES_CONFIRMATION_REQUIRED",
                confirmationToken: result.confirmationToken,
                affected: result.affected,
                preserved: result.preserved,
                collisions: result.collisions,
                first: result.first,
              });
              return;
            case "applied":
            case "replayed":
              sendAuthJson(response, 200, { revision: result.revision });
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
            case "state-conflict":
            case "idempotency-conflict":
              response.status(409).end();
              return;
            default:
              response.status(503).end();
          }
        } catch {
          response.status(503).end();
        }
      });
  return router;
}
