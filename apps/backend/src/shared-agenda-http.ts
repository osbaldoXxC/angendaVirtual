import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { getAuthWebOrigin, handleAuthPreflight, protectAuthRequest, sendAuthJson, type AuthHttpChannel } from "./auth-http-boundary.js";
import { querySharedAgenda } from "./shared-agenda.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

export function createSharedAgendaRouter({ prisma, clock, channel }: { prisma: PrismaClient; clock: () => Date; channel: AuthHttpChannel }) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel), get = protectAuthRequest(origin, "GET");
  const list: RequestHandler = async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) { response.status(401).end(); return; }
    try {
      const result = await querySharedAgenda(prisma, token, request.params.ownerId, clock, { kind: "list", cursor: request.params.cursor ?? null });
      if (result.status === "invalid") { response.status(400).end(); return; }
      if (result.status === "unauthorized") { response.status(401).end(); return; }
      if (result.status !== "ok") { response.status(404).end(); return; }
      sendAuthJson(response, 200, { items: result.items, nextCursor: result.nextCursor });
    } catch { response.status(503).end(); }
  };
  for (const path of ["/:ownerId/appointments", "/:ownerId/appointments/page/:cursor"])
    router.route(path).options(handleAuthPreflight(origin, "GET")).get(get, list);
  router.route("/:ownerId/appointments/:id").options(handleAuthPreflight(origin, "GET")).get(get, async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) { response.status(401).end(); return; }
    try {
      const result = await querySharedAgenda(prisma, token, request.params.ownerId, clock, { kind: "detail", id: request.params.id });
      if (result.status === "invalid") { response.status(400).end(); return; }
      if (result.status === "unauthorized") { response.status(401).end(); return; }
      if (result.status !== "ok") { response.status(404).end(); return; }
      sendAuthJson(response, 200, result.items[0]);
    } catch { response.status(503).end(); }
  });
  return router;
}
