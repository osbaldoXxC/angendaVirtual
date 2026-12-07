import { isIP } from "node:net";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  createAuthHttpApp,
  getAuthWebOrigin,
  handleAuthAccessRequest,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import type { createRecoveryReauthService } from "./recovery-reauth.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const startInput = z.union([
  z.strictObject({ password: z.string() }),
  z.strictObject({ challengeId: uuid, requestId: uuid }),
]);
// Malformed code strings must reach the service's attempt accounting.
const verifyInput = z.strictObject({ challengeId: uuid, code: z.string() });
const regenerateInput = z.strictObject({ proof: z.string() });
// The final character includes the two zero padding bits of a 32-byte token.
const opaqueAccessToken = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

export type ReauthHttpDependencies = {
  service: ReturnType<typeof createRecoveryReauthService>;
  channel: AuthHttpChannel;
};

function handleReauthPost<T extends object>(
  channel: AuthHttpChannel["kind"],
  schema: z.ZodType<T>,
  execute: (
    input: T,
    accessToken: string,
    request: Request,
    response: Response,
  ) => Promise<void>,
) {
  return handleAuthAccessRequest(channel, async (request, response, token) => {
    if (!opaqueAccessToken.test(token)) {
      response.status(401).end();
      return;
    }
    const parsed = schema.safeParse(request.body);
    if (
      !parsed.success ||
      Object.keys(parsed.data).length !== Object.keys(request.body).length
    ) {
      response.status(400).end();
      return;
    }
    await execute(parsed.data, token, request, response);
  });
}

/** Mount under /api/v1/auth before any body parser. */
export function createReauthRouter({
  service,
  channel,
}: ReauthHttpDependencies) {
  const router = Router({ caseSensitive: true, strict: true });
  const webOrigin = getAuthWebOrigin(channel);
  const post = protectAuthRequest(webOrigin, "POST");
  const options = handleAuthPreflight(webOrigin, "POST");

  router
    .route("/reauth/start")
    .options(options)
    .post(
      post,
      readAuthJson,
      handleReauthPost(
        channel.kind,
        startInput,
        async (input, accessToken, request, response) => {
          const ip = request.socket.remoteAddress;
          if (ip === undefined || !isIP(ip)) {
            response.status(503).end();
            return;
          }
          if ("requestId" in input) {
            await service.resend({ ...input, accessToken, ip });
            response.status(202).end();
            return;
          }
          const result = await service.start({ ...input, accessToken, ip });
          if (result === null) {
            response.status(401).end();
            return;
          }
          sendAuthJson(response, 202, { challengeId: result.challengeId });
        },
      ),
    );

  router
    .route("/reauth/verify")
    .options(options)
    .post(
      post,
      readAuthJson,
      handleReauthPost(
        channel.kind,
        verifyInput,
        async (input, accessToken, _request, response) => {
          const result = await service.verify({ ...input, accessToken });
          if (result === null) {
            response.status(401).end();
            return;
          }
          sendAuthJson(response, 200, { proof: result.proof });
        },
      ),
    );

  router
    .route("/recovery-codes/regenerate")
    .options(options)
    .post(
      post,
      readAuthJson,
      handleReauthPost(
        channel.kind,
        regenerateInput,
        async (input, accessToken, _request, response) => {
          const codes = await service.regenerate({ ...input, accessToken });
          if (codes === null) {
            response.status(401).end();
            return;
          }
          sendAuthJson(response, 201, { codes });
        },
      ),
    );

  return router;
}

export function createReauthHttpApp(deps: ReauthHttpDependencies) {
  return createAuthHttpApp(createReauthRouter(deps));
}
