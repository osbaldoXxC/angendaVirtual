import {
  readSyncReceipt,
  readTimedPayload,
  type QueuedOwnedAction,
} from "../src/offline/sync-coordinator";
import { describe, expect, it, vi } from "vitest";
import {
  confirmOnlineApproval,
  readApprovalPreview,
  startOnlineApproval,
  type OfflineApproval,
} from "../src/offline/sync-approval";

const owner = "00000000-0000-4000-8000-000000000001";
const draft = {
  format: 1,
  actorId: owner,
  ownerId: owner,
  sessionId: "00000000-0000-4000-8000-000000000002",
  requestKey: "00000000-0000-4000-8000-000000000003",
  action: "prepareApproval",
  requestId: "00000000-0000-4000-8000-000000000004",
  appointmentId: "00000000-0000-4000-8000-000000000005",
  baseVersion: 4,
  state: "queued",
} satisfies OfflineApproval;
const request = {
  id: draft.requestId,
  appointmentId: draft.appointmentId,
  ownerId: owner,
  role: "OWNER",
  status: "PENDING",
  versionMatches: true,
  baseVersion: 4,
  patch: { title: "Título ficticio nuevo", priority: "URGENT" },
  current: { title: "Título ficticio actual", priority: "NORMAL" },
};

function transport() {
  const read = vi.fn<Parameters<typeof readApprovalPreview>[0]["read"]>();
  const write = vi.fn<Parameters<typeof readApprovalPreview>[0]["write"]>();
  const session = { read, write } as Parameters<typeof readApprovalPreview>[0];
  return { session, read, write };
}

describe("I02 mobile offline approval handoff", () => {
  it("revalidates owner, request, version and supported text fields before displaying an approval", async () => {
    const { read, write, session } = transport();
    read.mockResolvedValueOnce(Response.json(request));
    await expect(readApprovalPreview(session, draft)).resolves.toEqual([
      {
        field: "title",
        current: "Título ficticio actual",
        proposed: "Título ficticio nuevo",
      },
    ]);
    expect(read).toHaveBeenCalledWith(
      "/api/v1/change-requests/" + draft.requestId,
    );
    for (const replacement of [
      { id: "different-request" },
      { appointmentId: "different-appointment" },
      { role: "ASSISTANT" },
      { ownerId: "different-owner" },
      { status: "CANCELLED" },
      { versionMatches: false },
      { baseVersion: 5 },
      { patch: { priority: "URGENT" } },
    ]) {
      read.mockResolvedValueOnce(Response.json({ ...request, ...replacement }));
      await expect(readApprovalPreview(session, draft)).resolves.toBeNull();
    }
    read.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(readApprovalPreview(session, draft)).resolves.toBeNull();
    expect(write).not.toHaveBeenCalled();
  });

  it("accepts only an issued challenge and never treats an uncertain receipt as committed", async () => {
    const { write, session } = transport();
    const challengeId = "00000000-0000-4000-8000-000000000009";
    write.mockResolvedValueOnce(
      Response.json({ challengeId }, { status: 202 }),
    );
    await expect(
      startOnlineApproval(session, draft, draft.requestKey),
    ).resolves.toBe(challengeId);
    expect(write).toHaveBeenLastCalledWith(
      "/api/v1/approval/" + draft.requestId + "/start",
      { requestKey: draft.requestKey },
    );
    write.mockResolvedValueOnce(
      Response.json({ challengeId: "invalid" }, { status: 202 }),
    );
    await expect(
      startOnlineApproval(session, draft, draft.requestKey),
    ).resolves.toBeNull();
    write.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(
      startOnlineApproval(session, draft, draft.requestKey),
    ).resolves.toBeNull();
    const valid = {
      challengeId,
      requestKey: draft.requestKey,
      code: "ABCDEFGH",
    };
    write.mockClear();
    await expect(
      confirmOnlineApproval(session, draft, { ...valid, code: "00000000" }),
    ).resolves.toBe("invalid");
    expect(write).not.toHaveBeenCalled();
    for (const status of [400, 403, 404, 409, 412, 503, 204]) {
      write.mockResolvedValueOnce(new Response(null, { status }));
      const expected =
        status === 204 ? "applied" : status === 503 ? "uncertain" : "invalid";
      await expect(confirmOnlineApproval(session, draft, valid)).resolves.toBe(
        expected,
      );
      expect(write).toHaveBeenLastCalledWith(
        "/api/v1/approval/" + draft.requestId + "/approve",
        valid,
      );
    }
  });
});

describe("I02 mobile synchronization boundaries", () => {
  it("refuses incompatible modalities, contact data and inverted time ranges", () => {
    const payload = {
      title: "Cita ficticia",
      reason: "Ensayo",
      place: "Local",
      modality: "VIRTUAL",
      timeZone: "UTC",
      priority: "NORMAL",
      visibility: "PRIVATE",
      startsAt: "2027-01-11T09:00:00Z",
      endsAt: "2027-01-11T10:00:00Z",
    };
    expect(
      readTimedPayload({
        ...payload,
        meetingLink: "https://agenda.example.invalid/fixture",
      }),
    ).toMatchObject({ modality: "VIRTUAL" });
    for (const changed of [
      { modality: "IN_PERSON" },
      { modality: "CUSTOM", customModalityId: "invalid" },
      { phoneNumber: "5551234567" },
      {
        modality: "PHONE",
        meetingLink: "https://agenda.example.invalid/fixture",
      },
      { endsAt: "2027-01-11T08:00:00Z" },
      { visibility: "INVALID" },
    ])
      expect(readTimedPayload({ ...payload, ...changed })).toBeNull();
  });

  it("requires typed server receipts before reporting a delegated proposal or comment saved", () => {
    const delegated = {
      ...draft,
      action: "delegatedChange",
      patch: { title: "Propuesta ficticia" },
    } satisfies QueuedOwnedAction;
    const commentId = "00000000-0000-4000-8000-000000000007";
    const comment = {
      ...draft,
      action: "editComment",
      commentId,
      commentVersion: 4,
      text: "Comentario ficticio",
    } satisfies QueuedOwnedAction;
    const receipt = (fields: Record<string, unknown>) => ({
      results: [{ opId: draft.requestKey, status: "applied", ...fields }],
    });
    expect(
      readSyncReceipt(delegated, receipt({ resultId: draft.requestId })),
    ).toEqual({ state: "uncertain" });
    expect(
      readSyncReceipt(
        delegated,
        receipt({ resultId: draft.requestId, expiresAt: "invalid" }),
      ),
    ).toEqual({ state: "uncertain" });
    expect(
      readSyncReceipt(
        delegated,
        receipt({
          resultId: draft.requestId,
          expiresAt: "2027-01-12T00:00:00Z",
        }),
      ),
    ).toEqual({ state: "submitted", resultId: draft.requestId });
    expect(
      readSyncReceipt(comment, receipt({ resultId: commentId, version: 4 })),
    ).toEqual({ state: "uncertain" });
    expect(
      readSyncReceipt(
        comment,
        receipt({ resultId: draft.requestId, version: 5 }),
      ),
    ).toEqual({ state: "uncertain" });
    expect(
      readSyncReceipt(comment, receipt({ resultId: commentId, version: 5 })),
    ).toEqual({ state: "applied" });
  });
});
