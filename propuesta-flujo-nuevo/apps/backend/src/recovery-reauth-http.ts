import { isIP } from "node:net";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { getAuthWebOrigin, handleAuthPreflight, protectAuthRequest, readAccessToken, readAuthJson, sendAuthJson, type AuthHttpChannel } from "./auth-http-boundary.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { validCsrf } from "./session-lifecycle-http.js";
import { withExperimentalJournalGuard } from "./durable-experimental-closure.js";
import { createRecoveryReauthService, type RecoveryReauthDependencies } from "./recovery-reauth.js";

export type RecoveryReauthTransportDependencies = Pick<RecoveryReauthDependencies, "hmacKey" | "provider" | "admit">;
type Dependencies = RecoveryReauthDependencies & { channel: AuthHttpChannel; csrfKey: Uint8Array };
const start = z.strictObject({ password: z.string() });
const resend = z.strictObject({ challengeId: z.uuid(), requestId: z.uuid() });
const verify = z.strictObject({ challengeId: z.uuid(), code: z.string() });
const regenerate = z.strictObject({ proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

/** Mounted at /api/v1/auth; service rechecks the same access token and session under lock. */
export function createRecoveryReauthRouter(deps: Dependencies) {
  if (deps.csrfKey.byteLength < 32) throw new TypeError("CSRF key too short");
  const origin = getAuthWebOrigin(deps.channel);
  const router = Router({ caseSensitive: true, strict: true });
  const service = createRecoveryReauthService(deps);
  async function authorize(request: Request, response: Response): Promise<string | null> {
    const token = readAccessToken(request, deps.channel.kind);
    if (!token) { response.status(401).end(); return null; }
    if (!deps.journal || deps.journal.prisma !== deps.prisma) { response.status(503).end(); return null; }
    const result = await withExperimentalJournalGuard({ ...deps.journal, work: tx => authenticateAccessToken(tx, token, deps.clock) });
    if (result.status !== "ok") { response.status(503).end(); return null; }
    if (!result.value) { response.status(401).end(); return null; }
    if (deps.channel.kind === "web" && !validCsrf(request, deps.csrfKey, result.value.sessionId)) { response.status(403).end(); return null; }
    return token;
  }
  const routes = ["/recovery-reauth/start", "/recovery-reauth/resend", "/recovery-reauth/verify", "/recovery-codes/regenerate"] as const;
  for (const path of routes) {
    router.route(path).options(handleAuthPreflight(origin, "POST"))
      .post(protectAuthRequest(origin, "POST", "session"), readAuthJson, async (request, response) => {
        try {
          const token = await authorize(request, response);
          if (!token) return;
          if ((path === "/recovery-reauth/start" || path === "/recovery-reauth/resend") && (!request.socket.remoteAddress || !isIP(request.socket.remoteAddress))) { response.status(503).end(); return; }
          if (path === "/recovery-reauth/start") {
            const body = start.safeParse(request.body); if (!body.success) { response.status(400).end(); return; }
            const value = await service.start({ accessToken: token, password: body.data.password, ip: request.socket.remoteAddress ?? "" });
            if (!value) { response.status(409).end(); return; }
            sendAuthJson(response, 200, value); return;
          }
          if (path === "/recovery-reauth/resend") {
            const body = resend.safeParse(request.body); if (!body.success) { response.status(400).end(); return; }
            await service.resend({ accessToken: token, ...body.data, ip: request.socket.remoteAddress ?? "" });
            response.status(204).end(); return;
          }
          if (path === "/recovery-reauth/verify") {
            const body = verify.safeParse(request.body); if (!body.success) { response.status(400).end(); return; }
            const value = await service.verify({ accessToken: token, ...body.data });
            if (!value) { response.status(409).end(); return; }
            sendAuthJson(response, 200, value); return;
          }
          const body = regenerate.safeParse(request.body); if (!body.success) { response.status(400).end(); return; }
          const codes = await service.regenerate({ accessToken: token, proof: body.data.proof });
          if (!codes) { response.status(409).end(); return; }
          sendAuthJson(response, 200, { codes });
        } catch { response.status(503).end(); }
      });
  }
  return router;
}
