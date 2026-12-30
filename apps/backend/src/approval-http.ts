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
import type { createApprovalChallengeService } from "./approval-challenges.js";

/** Only mounted when the host supplies real admission, mail and resolver. */
export function createApprovalRouter({
  channel,
  service,
}: {
  channel: AuthHttpChannel;
  service: ReturnType<typeof createApprovalChallengeService>;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel),
    post = protectAuthRequest(origin, "POST");
  const id = z.uuid().transform((value) => value.toLowerCase());
  const start = z.strictObject({ requestKey: id });
  const resend = z.strictObject({ challengeId: id, requestKey: id });
  const approval = z.strictObject({
    challengeId: id,
    requestKey: id,
    code: z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/),
  });
  router
    .route("/:requestId/start")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const requestId = id.safeParse(request.params.requestId),
        body = start.safeParse(request.body);
      if (!requestId.success || !body.success) {
        response.status(400).end();
        return;
      }
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await service.start(
          token,
          requestId.data,
          body.data.requestKey,
        );
        if (!result) {
          response.status(503).end();
          return;
        }
        switch (result.status) {
          case "created":
          case "replayed":
            sendAuthJson(response, 202, { challengeId: result.challengeId });
            return;
          case "expired":
            sendAuthJson(response, 409, { code: "CHALLENGE_EXPIRED" });
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
        }
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/:requestId/resend")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const requestId = id.safeParse(request.params.requestId),
        body = resend.safeParse(request.body);
      if (!requestId.success || !body.success) {
        response.status(400).end();
        return;
      }
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        await service.resend(
          token,
          requestId.data,
          body.data.challengeId,
          body.data.requestKey,
        );
        response.status(202).end();
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/:requestId/approve")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const requestId = id.safeParse(request.params.requestId),
        body = approval.safeParse(request.body);
      if (!requestId.success || !body.success) {
        response.status(400).end();
        return;
      }
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await service.approve(
          token,
          requestId.data,
          body.data.challengeId,
          body.data.requestKey,
          body.data.code,
        );
        if (result === "applied" || result === "replayed") {
          response.status(204).end();
          return;
        }
        if (result === "idempotency-conflict") {
          response.status(409).end();
          return;
        }
        response.status(result === "unavailable" ? 503 : 403).end();
      } catch {
        response.status(503).end();
      }
    });
  return router;
}
