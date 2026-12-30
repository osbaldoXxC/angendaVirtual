import type { PrismaClient } from "@prisma/client";
import { Router } from "express";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import { createPushDeviceService } from "./push-devices.js";

/** Mobile only. Host must provide keys from secret configuration; no push sending. */
export function createPushDevicesRouter({
  prisma,
  clock,
  channel,
  encryptionKey,
  digestKey,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
  encryptionKey: Uint8Array;
  digestKey: Uint8Array;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel),
    service = createPushDeviceService({
      prisma,
      clock,
      encryptionKey,
      digestKey,
    });
  for (const action of ["register", "revoke"] as const) {
    router
      .route(`/${action}`)
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        protectAuthRequest(origin, "POST"),
        readAuthJson,
        async (request, response) => {
          if (channel.kind !== "mobile") {
            response.status(404).end();
            return;
          }
          const accessToken = readAppointmentAccessToken(request, channel);
          if (!accessToken) {
            response.status(401).end();
            return;
          }
          try {
            const result =
              action === "register"
                ? await service.register(accessToken, request.body)
                : await service.revoke(accessToken, request.body);
            switch (result.status) {
              case "registered":
              case "replayed":
              case "revoked":
                response.status(204).end();
                return;
              case "invalid":
                response.status(400).end();
                return;
              case "unauthorized":
                response.status(401).end();
                return;
              case "state-conflict":
                sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
                return;
              case "idempotency-conflict":
                sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
                return;
              case "unavailable":
                response.status(503).end();
                return;
            }
          } catch {
            response.status(503).end();
          }
        },
      );
  }
  return router;
}
