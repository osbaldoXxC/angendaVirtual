import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import {
  getAuthWebOrigin, handleAuthPreflight, protectAuthRequest, readAuthJson,
  sendAuthJson, type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { revokeAssistantLink } from "./assistant-link-revocation.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

const identifier = z.uuid();
const emptyBody = z.strictObject({});

export type AssistantLinkHttpDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
};

/** The authenticated original owner is derived in the revocation transaction. */
export function createAssistantLinkRouter({ prisma, clock, channel }: AssistantLinkHttpDependencies) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel);
  const revoke: RequestHandler = async (request, response) => {
    const id = identifier.safeParse(request.params.assistantId);
    if (!id.success || !emptyBody.safeParse(request.body).success) { response.status(400).end(); return; }
    const token = readAppointmentAccessToken(request, channel);
    if (!token) { response.status(401).end(); return; }
    try {
      const result = await revokeAssistantLink(prisma, token, id.data, clock);
      switch (result.status) {
        case "revoked":
        case "already-revoked": response.status(204).end(); return;
        case "unauthorized": response.status(401).end(); return;
        case "not-found": response.status(404).end(); return;
        case "invalid": response.status(400).end(); return;
        case "unavailable": sendAuthJson(response, 503, { code: "REVOCATION_UNAVAILABLE" }); return;
      }
    } catch {
      sendAuthJson(response, 503, { code: "REVOCATION_UNAVAILABLE" });
    }
  };
  router.route("/:assistantId/revoke")
    .options(handleAuthPreflight(origin, "POST"))
    .post(protectAuthRequest(origin, "POST"), readAuthJson, revoke);
  return router;
}
