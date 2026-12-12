import type { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { getAuthWebOrigin, handleAuthPreflight, protectAuthRequest, readAuthJson, sendAuthJson, type AuthHttpChannel } from "./auth-http-boundary.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import { listCivilSeriesDrafts, readCivilSeriesDraft, saveCivilSeriesDraft } from "./civil-series-drafts.js";

/** Draft operations only: no recurrence is activated and no appointment is created. */
export function createCivilSeriesDraftRouter({ prisma, clock, channel }: { prisma: PrismaClient; clock: () => Date; channel: AuthHttpChannel }) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel), post = protectAuthRequest(origin, "POST"), get = protectAuthRequest(origin, "GET");
  router.route("/").options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) { response.status(401).end(); return; }
      try {
        const result = await saveCivilSeriesDraft(prisma, token, request.body, clock);
        if (result.status === "created" || result.status === "replayed") { sendAuthJson(response, result.status === "created" ? 201 : 200, { id: result.id, state: "DRAFT" }); return; }
        if (result.status === "invalid") { response.status(400).end(); return; }
        if (result.status === "unauthorized") { response.status(401).end(); return; }
        if (result.status === "not-found") { response.status(404).end(); return; }
        if (result.status === "idempotency-conflict") { response.status(409).end(); return; }
        response.status(503).end();
      } catch { response.status(503).end(); }
    });
  router.route(["/list", "/list/:cursor"]).options(handleAuthPreflight(origin, "GET")).get(get, async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) { response.status(401).end(); return; }
    const query = z.strictObject({ cursor: z.uuid().optional() }).safeParse(request.params);
    if (!query.success) { response.status(400).end(); return; }
    try {
      const result = await listCivilSeriesDrafts(prisma, token, query.data.cursor, clock);
      if (result.status === "invalid") { response.status(400).end(); return; }
      if (result.status === "unauthorized") { response.status(401).end(); return; }
      sendAuthJson(response, 200, { items: result.items, nextCursor: result.nextCursor });
    } catch { response.status(503).end(); }
  });
  router.route("/:id").options(handleAuthPreflight(origin, "GET")).get(get, async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) { response.status(401).end(); return; }
    try {
      const result = await readCivilSeriesDraft(prisma, token, request.params.id, clock);
      if (result.status === "invalid") { response.status(400).end(); return; }
      if (result.status === "unauthorized") { response.status(401).end(); return; }
      if (result.status === "not-found") { response.status(404).end(); return; }
      sendAuthJson(response, 200, result.draft);
    } catch { response.status(503).end(); }
  });
  return router;
}
