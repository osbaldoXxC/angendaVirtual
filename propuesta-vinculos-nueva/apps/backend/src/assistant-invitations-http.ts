import { createHmac, timingSafeEqual } from "node:crypto";
import { Router, type Request } from "express";
import { z } from "zod";
import { getAuthWebOrigin, handleAuthPreflight, protectAuthRequest, readAccessToken, readAuthJson, sendAuthJson } from "./auth-http-boundary.js";
import { createAssistantInvitationService } from "./assistant-invitations.js";
import { acceptAssistantInvitation } from "./assistant-invitation-accept.js";

type Dependencies = Parameters<typeof createAssistantInvitationService>[0] & {
  transport: { kind: "web"; origin: string; csrfKey: Uint8Array } | { kind: "mobile" };
};
const issue = z.strictObject({ email: z.string() });
const accept = z.strictObject({ token: z.string() });

export function createAssistantInvitationsRouter(dependencies: Dependencies) {
  const router = Router({ caseSensitive: true, strict: true });
  const service = createAssistantInvitationService(dependencies);
  const origin = getAuthWebOrigin(dependencies.transport);
  const key = dependencies.transport.kind === "web" ? Buffer.from(dependencies.transport.csrfKey) : null;
  if (key && key.length < 32) throw new TypeError("CSRF key is too short");
  const verifyCsrf = (request: Request) => {
    const token = readAccessToken(request, "web");
    const values = request.headersDistinct["x-agenda-csrf"];
    const proof = values?.length === 1 ? values[0] : undefined;
    if (!token || !proof || !/^[A-Za-z0-9_-]{43}$/.test(proof)) return false;
    const expected = createHmac("sha256", key!).update("agenda/events/csrf/v1\0").update(token).digest("base64url");
    return timingSafeEqual(Buffer.from(proof), Buffer.from(expected));
  };
  const options = { requestHeaders: ["Content-Type", "X-Agenda-CSRF"], verifyCsrf };
  for (const path of ["/assistant-invitations", "/assistant-invitations/accept"]) {
    router.options(path, handleAuthPreflight(origin, "POST", options));
  }
  router.post("/assistant-invitations", protectAuthRequest(origin, "POST", options), readAuthJson, async (request, response) => {
    const parsed = issue.safeParse(request.body);
    if (!parsed.success) return void response.status(400).end();
    const token = readAccessToken(request, dependencies.transport.kind);
    if (!token) return void response.status(401).end();
    try {
      const result = await service.issue(token, parsed.data.email);
      const status = result.status === "issued" ? 202 : result.status === "invalid" ? 400 : result.status === "unauthorized" ? 401 : result.status === "rate-limited" ? 429 : 503;
      sendAuthJson(response, status, { status: result.status });
    } catch { response.status(503).end(); }
  });
  router.post("/assistant-invitations/accept", protectAuthRequest(origin, "POST", options), readAuthJson, async (request, response) => {
    const parsed = accept.safeParse(request.body);
    if (!parsed.success) return void response.status(400).end();
    const token = readAccessToken(request, dependencies.transport.kind);
    if (!token) return void response.status(401).end();
    try {
      const result = await acceptAssistantInvitation(dependencies, token, parsed.data.token);
      const status = result.status === "accepted" ? 200 : result.status === "invalid" ? 400 : result.status === "expired" ? 410 : result.status === "unauthorized" ? 401 : 503;
      sendAuthJson(response, status, { status: result.status });
    } catch { response.status(503).end(); }
  });
  return router;
}
