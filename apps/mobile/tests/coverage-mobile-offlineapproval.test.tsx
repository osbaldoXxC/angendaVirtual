import { it, expect, vi } from "vitest";
import {
  classifyOfflinePreparation as prepare,
  type PreparationContext,
} from "../src/offline/preparation";
import {
  readApprovalPreview,
  startOnlineApproval,
  confirmOnlineApproval,
  type OfflineApproval,
} from "../src/offline/sync-approval";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/offlineapproval.json";
const actorId = "11111111-1111-4111-8111-111111111111",
  other = "22222222-2222-4222-8222-222222222222",
  challengeId = "33333333-3333-4333-8333-333333333333",
  requestKey = "44444444-4444-4444-8444-444444444444";
const draft: OfflineApproval = {
  format: 1,
  actorId,
  ownerId: actorId,
  sessionId: other,
  requestKey,
  state: "queued",
  action: "prepareApproval",
  appointmentId: other,
  requestId: challengeId,
  baseVersion: 4,
};
const request = {
  id: draft.requestId,
  appointmentId: other,
  ownerId: actorId,
  status: "PENDING",
  role: "OWNER",
  versionMatches: true,
  baseVersion: 4,
  patch: { title: "B", reason: "new" },
  current: { title: "A" },
};
const variants: Record<string, object[]> = {
  Denied: [
    { actorId: "" },
    { ownerId: "" },
    { action: "editOwnComment", commentAuthorId: other },
    { action: "prepareApproval", ownerId: other },
    { action: "prepareApproval", requestOwnerId: other },
    { action: "unknown" },
  ],
  Pending: [
    "createAppointment",
    "addOwnComment",
    "acknowledge",
    "markDone",
    "prepareDelegation",
    "modifyAppointment",
    "cancelAppointment",
    "deleteAppointment",
    "editOwnComment",
  ].map((action) => ({ action })),
  Delegated: [
    "modifyAppointment",
    "cancelAppointment",
    "deleteAppointment",
  ].map((action) => ({ action, ownerId: other })),
  Stale: [
    { status: "DENIED" },
    { id: other },
    { appointmentId: actorId },
    { role: "ASSISTANT" },
    { ownerId: other },
    { versionMatches: false },
    { baseVersion: 5 },
    { patch: null },
    { current: null },
    { offline: true },
  ],
  Blocked: [{ http: 400 }, { challengeId: null }, { challengeId: "bad" }],
  Invalid: [
    { code: "short" },
    ...[400, 403, 404, 409, 412].map((http) => ({ http })),
  ],
  Uncertain: [{ http: 503 }, { offline: true }],
};
for (const [key, steps] of Object.entries(traces))
  for (const [i, variant] of (variants[key] ?? [{}]).entries())
    it(key + " " + i, async () => {
      const read = vi.fn(),
        write = vi.fn(),
        session = { read, write } as Parameters<typeof readApprovalPreview>[0];
      const v = variant as { http?: number; offline?: boolean; code?: string };
      for (const [action] of steps) {
        switch (action) {
          case "deny":
          case "prepare":
          case "request":
          case "approve": {
            const context = {
              actorId,
              ownerId: actorId,
              commentAuthorId: actorId,
              requestOwnerId: actorId,
              action: "prepareApproval",
              ...(["deny", "prepare", "request"].includes(action) ? v : {}),
            } as PreparationContext;
            expect(prepare(context)).toEqual(
              action === "deny"
                ? { allowed: false }
                : {
                    allowed: true,
                    outcome:
                      action === "prepare"
                        ? "pending"
                        : action === "request"
                          ? "owner-request"
                          : "online-approval-required",
                  },
            );
            expect(write).not.toHaveBeenCalled();
            break;
          }
          case "preview":
          case "stale":
            read.mockResolvedValueOnce(
              v.offline && action === "stale"
                ? null
                : Response.json(
                    action === "stale" ? { ...request, ...v } : request,
                  ),
            );
            expect(await readApprovalPreview(session, draft)).toEqual(
              action === "stale"
                ? null
                : [{ field: "title", current: "A", proposed: "B" }],
            );
            expect(read).toHaveBeenCalledExactlyOnceWith(
              "/api/v1/change-requests/" + draft.requestId,
            );
            expect(write).not.toHaveBeenCalled();
            break;
          case "failed":
          case "start":
            write.mockResolvedValueOnce(
              Response.json(action === "failed" ? v : { challengeId }, {
                status: action === "failed" ? (v.http ?? 202) : 202,
              }),
            );
            expect(await startOnlineApproval(session, draft, requestKey)).toBe(
              action === "failed" ? null : challengeId,
            );
            expect(write).toHaveBeenCalledExactlyOnceWith(
              "/api/v1/approval/" + draft.requestId + "/start",
              { requestKey },
            );
            break;
          case "confirm":
          case "reject":
          case "unknown": {
            const input = {
              challengeId,
              requestKey: other,
              code: v.code ?? "ABCDEF23",
            };
            if (!v.code)
              write.mockResolvedValueOnce(
                v.offline
                  ? null
                  : new Response(null, { status: v.http ?? 204 }),
              );
            expect(await confirmOnlineApproval(session, draft, input)).toBe(
              action === "confirm"
                ? "applied"
                : action === "reject"
                  ? "invalid"
                  : "uncertain",
            );
            if (v.code) expect(write).toHaveBeenCalledOnce();
            else
              expect(write).toHaveBeenLastCalledWith(
                "/api/v1/approval/" + draft.requestId + "/approve",
                input,
              );
            break;
          }
          default:
            throw Error(action);
        }
      }
    });
