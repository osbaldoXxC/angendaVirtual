import { createHmac, timingSafeEqual } from "node:crypto";
import { Router, type Request } from "express";
import { getAuthWebOrigin, handleAuthPreflight, protectAuthRequest, readAccessToken, readAuthJson, sendAuthJson } from "./auth-http-boundary.js";
import { listOwnedAssistantLinks, revokeAssistantLink } from "./assistant-link-revocation.js";

type Dependencies = Parameters<typeof revokeAssistantLink>[0] & {
  transport: { kind: "web"; origin: string; csrfKey: Uint8Array } | { kind: "mobile" };
};

export function createAssistantLinkRevocationRouter(deps: Dependencies) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(deps.transport);
  const key = deps.transport.kind === "web" ? Buffer.from(deps.transport.csrfKey) : null;
  if (key && key.length < 32) throw new TypeError("CSRF key is too short");
  const csrf = (token: string) => createHmac("sha256", key!).update("agenda/events/csrf/v1\0").update(token).digest("base64url");
  const verifyCsrf = (request: Request) => {
    const token = readAccessToken(request, "web");
    const values = request.headersDistinct["x-agenda-csrf"];
    const proof = values?.length === 1 ? values[0] : undefined;
    return Boolean(token && proof && /^[A-Za-z0-9_-]{43}$/.test(proof) && timingSafeEqual(Buffer.from(proof), Buffer.from(csrf(token))));
  };
  const readOptions = { requestHeaders: [], exposesCsrf: true };
  const writeOptions = { requestHeaders: ["Content-Type", "X-Agenda-CSRF"], verifyCsrf };
  router.options("/assistant-links", handleAuthPreflight(origin, "GET", readOptions));
  router.get("/assistant-links", protectAuthRequest(origin, "GET", readOptions), async (request, response) => {
    const token = readAccessToken(request, deps.transport.kind);
    if (!token) return void response.status(401).end();
    try {
      const links = await listOwnedAssistantLinks(deps, token);
      if (!links) return void response.status(401).end();
      if (key) response.set("X-Agenda-CSRF", csrf(token));
      sendAuthJson(response, 200, { links });
    } catch { response.status(503).end(); }
  });
  router.options("/assistant-links/revoke", handleAuthPreflight(origin, "POST", writeOptions));
  router.post("/assistant-links/revoke", protectAuthRequest(origin, "POST", writeOptions), readAuthJson, async (request, response) => {
    const token = readAccessToken(request, deps.transport.kind);
    if (!token) return void response.status(401).end();
    try {
      const result = await revokeAssistantLink(deps, token, request.body);
      const status = result.status === "revoked" ? 200 : result.status === "invalid" ? 400 : result.status === "unauthorized" ? 401 : result.status === "not-found" ? 404 : result.status === "stale-revision" ? 412 : 503;
      sendAuthJson(response, status, { status: result.status });
    } catch { response.status(503).end(); }
  });
  return router;
}
