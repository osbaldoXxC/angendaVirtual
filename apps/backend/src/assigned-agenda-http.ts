import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { queryAssignedAgenda } from "./assigned-agenda.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

export function createAssignedAgendaRouter({
  prisma,
  clock,
  channel,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel),
    get = protectAuthRequest(origin, "GET");
  const list: RequestHandler = async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    const { ownerId } = request.params;
    const cursor = request.params.cursor ?? null;
    if (
      typeof ownerId !== "string" ||
      (cursor !== null && typeof cursor !== "string")
    ) {
      response.status(400).end();
      return;
    }
    try {
      const result = await queryAssignedAgenda(prisma, token, clock, ownerId, {
        kind: "list",
        cursor,
      });
      if (result.status === "invalid") {
        response.status(400).end();
        return;
      }
      if (result.status === "unauthorized") {
        response.status(401).end();
        return;
      }
      if (result.status !== "ok") {
        response.status(404).end();
        return;
      }
      sendAuthJson(response, 200, {
        items: result.items,
        nextCursor: result.nextCursor,
      });
    } catch {
      response.status(503).end();
    }
  };
  for (const path of ["/owner/:ownerId", "/owner/:ownerId/page/:cursor"])
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, list);
  router
    .route("/owner/:ownerId/appointment/:id")
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await queryAssignedAgenda(
          prisma,
          token,
          clock,
          request.params.ownerId,
          { kind: "detail", id: request.params.id },
        );
        if (result.status === "invalid") {
          response.status(400).end();
          return;
        }
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status !== "ok") {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, result.items[0]);
      } catch {
        response.status(503).end();
      }
    });
  return router;
}
