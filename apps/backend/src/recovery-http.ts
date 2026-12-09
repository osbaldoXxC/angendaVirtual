import type { ExperimentalJournalOptions } from "./durable-experimental-closure.js";
import type { PrismaClient } from "@prisma/client";
import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { z } from "zod";
import {
  createAuthHttpApp,
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAccessToken,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import {
  getRecoveryCodeInitializationStatus,
  initializeRecoveryCodeSet,
} from "./recovery-code-store.js";

const initializeInput = z.strictObject({});
// Keep the recovery module API while sharing the agenda boundary parser.
export { readAccessToken };

export type RecoveryHttpDependencies = {
  prisma: PrismaClient;
  journal?: ExperimentalJournalOptions;
  clock: () => Date;
  channel: AuthHttpChannel;
};

function handleRecoveryRequest(
  channel: AuthHttpChannel["kind"],
  execute: (
    request: Request,
    response: Response,
    token: string,
  ) => Promise<void>,
): RequestHandler {
  return async (request, response) => {
    const token = readAccessToken(request, channel);
    if (token === null) {
      response.status(401).end();
      return;
    }

    try {
      await execute(request, response, token);
    } catch {
      response.status(503).end();
    }
  };
}

/** Mount under /api/v1/auth before any body parser. */
export function createRecoveryRouter({
  prisma,
  clock,
  channel,
  journal,
}: RecoveryHttpDependencies) {
  const router = Router({ caseSensitive: true, strict: true });
  const webOrigin = getAuthWebOrigin(channel);

  router
    .route("/recovery-codes/status")
    .options(handleAuthPreflight(webOrigin, "GET"))
    .get(
      protectAuthRequest(webOrigin, "GET"),
      handleRecoveryRequest(channel.kind, async (_request, response, token) => {
        const initialized = await getRecoveryCodeInitializationStatus(
          prisma,
          token,
          clock,
          journal,
        );
        if (initialized === null) {
          response.status(401).end();
          return;
        }
        sendAuthJson(response, 200, { initialized });
      }),
    );

  router
    .route("/recovery-codes/initialize")
    .options(handleAuthPreflight(webOrigin, "POST"))
    .post(
      protectAuthRequest(webOrigin, "POST"),
      readAuthJson,
      handleRecoveryRequest(channel.kind, async (request, response, token) => {
        // Check the original object's keys before relying on Zod's projection.
        if (
          !initializeInput.safeParse(request.body).success ||
          Object.keys(request.body).length !== 0
        ) {
          response.status(400).end();
          return;
        }

        const result = await initializeRecoveryCodeSet(
          prisma,
          token,
          clock,
          journal,
        );
        if (result.status !== "issued") {
          response.status(result.status === "unauthorized" ? 401 : 409).end();
          return;
        }
        sendAuthJson(response, 201, { codes: result.codes });
      }),
    );

  return router;
}

export function createRecoveryHttpApp(deps: RecoveryHttpDependencies) {
  return createAuthHttpApp(createRecoveryRouter(deps));
}
