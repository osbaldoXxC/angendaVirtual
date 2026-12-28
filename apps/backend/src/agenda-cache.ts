import { createHmac, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { sendAuthJson } from "./auth-http-boundary.js";

// A restart rotates the process secret. Losing a key only causes a cache miss.
const secret = randomBytes(32);
type Scope = { userId: string; sessionId: string };
function mac(actor: Scope, purpose: string, value = "") {
  return createHmac("sha256", secret)
    .update(JSON.stringify([purpose, actor.userId, actor.sessionId, value]))
    .digest();
}
export function calendarKey(actor: Scope) {
  return mac(actor, "web-calendar-key-v1").toString("base64");
}

// Call only after querying the current representation and rechecking the actor.
// POST uses a bodyless 204 rather than a conditional GET's 304.
export function sendCalendarPage(
  req: Request,
  res: Response,
  actor: Scope,
  body: object,
) {
  const scope = req.get("X-Agenda-Session");
  if (!scope) return sendAuthJson(res, 200, body);
  if (scope !== actor.sessionId) {
    res.status(403).end();
    return;
  }
  const revision = mac(
    actor,
    "web-calendar-page-v1",
    JSON.stringify([req.originalUrl, req.body, body]),
  ).toString("hex");
  res.set("X-Agenda-Revision", revision);
  if (req.get("X-Agenda-Revision") === revision) {
    res.status(req.method === "GET" ? 304 : 204).end();
    return;
  }
  sendAuthJson(res, 200, body);
}
