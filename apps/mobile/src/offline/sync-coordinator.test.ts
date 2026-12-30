import { expect, it, vi } from "vitest";
import { createOfflineGate } from "./offline-gate";
import {
  confirmOnlineApproval,
  readApprovalPreview,
  type OfflineApproval,
} from "./sync-approval";
import {
  createOfflineSyncCoordinator,
  readSyncReceipt,
  readTimedPayload,
  toSyncOperation,
  type QueuedOwnedAction,
} from "./sync-coordinator";

const appointmentId = "00000000-0000-4000-8000-000000000018";
const requestKey = "00000000-0000-4000-8000-0000000000AB";
const opId = requestKey.toLowerCase();
const row = {
  format: 1,
  actorId: "00000000-0000-4000-8000-000000000001",
  ownerId: "00000000-0000-4000-8000-000000000001",
  sessionId: "00000000-0000-4000-8000-000000000002",
  requestKey,
  action: "cancel",
  state: "sending",
  appointmentId,
  baseVersion: 9,
} satisfies QueuedOwnedAction;

it("copies the editable server fields without carrying unrelated data into an offline draft", () => {
  const form = {
    title: "Cita ficticia",
    reason: "Ensayo",
    place: "Local",
    modality: "VIRTUAL",
    startsAt: "2027-01-12T09:30:00-06:00",
    timeZone: "America/Mexico_City",
    priority: "NORMAL",
    visibility: "PRIVATE",
  };
  expect(
    readTimedPayload({
      ...form,
      id: appointmentId,
      notes: "no se copia",
      address: null,
    }),
  ).toEqual(form);
  expect(
    readTimedPayload({ ...form, startsAt: "2027-01-12T09:30" }),
  ).toBeNull();
});

it("sends one operation with the original request identity and no client authority fields", () => {
  expect(toSyncOperation(row)).toEqual({
    opId,
    action: "cancelTimed",
    payload: { appointmentId, baseVersion: 9, confirmed: true },
  });
  expect(toSyncOperation({ ...row, state: "uncertain" })).toEqual(
    toSyncOperation(row),
  );
});

it("accepts only a correlated receipt with the expected revision", () => {
  expect(
    readSyncReceipt(row, {
      results: [{ opId, status: "replayed", version: 10 }],
    }),
  ).toEqual({
    state: "applied",
  });
  expect(
    readSyncReceipt(row, {
      results: [{ opId, status: "applied", version: 7 }],
    }),
  ).toEqual({
    state: "uncertain",
  });
  expect(
    readSyncReceipt(row, {
      results: [{ opId: appointmentId, status: "applied", version: 10 }],
    }),
  ).toEqual({
    state: "uncertain",
  });
  expect(
    readSyncReceipt(row, {
      results: [
        { opId, status: "replayed" },
        { opId, status: "applied", version: 10 },
      ],
    }),
  ).toEqual({
    state: "uncertain",
  });
});

it("retains version conflicts and treats explicit rejection as final", () => {
  expect(
    readSyncReceipt(row, {
      results: [{ opId, status: "conflict", code: "VERSION_CONFLICT" }],
    }),
  ).toEqual({
    state: "conflict",
  });
  expect(
    readSyncReceipt(row, {
      results: [{ opId, status: "rejected", code: "NOT_AVAILABLE" }],
    }),
  ).toEqual({
    state: "rejected",
  });
  expect(
    readSyncReceipt(row, {
      results: [
        { opId, status: "unavailable", code: "NOT_APPLIED_OR_UNKNOWN" },
      ],
    }),
  ).toEqual({
    state: "uncertain",
  });
});
async function openQueue() {
  const gate = createOfflineGate({
    trustedElapsedMs: async () => 1,
    unlockDevice: async () => true,
    markPurgeRequired: async () => {},
    purgeScope: async () => {},
  });
  const encoder = new TextEncoder();
  const codec = {
    encode: (value: string) => encoder.encode(value),
    decode: (bytes: Uint8Array) => new TextDecoder().decode(bytes),
  };
  const records = new Map<string, Uint8Array>();
  const store = {
    scope: { accountId: row.actorId, ownerId: row.ownerId },
    list: async () => [...records.keys()].sort(),
    read: async (_area: string, id: string) => records.get(id)?.slice() ?? null,
    write: async (_area: string, id: string, value: Uint8Array) => {
      records.set(id, value.slice());
    },
    remove: async (_area: string, id: string) => records.delete(id),
    removeIfUnchanged: async (id: string, expected: Uint8Array) => {
      if (!Buffer.from(records.get(id) ?? []).equals(expected))
        throw new Error("Queue item changed");
      records.delete(id);
    },
    removeAndInsert: async (
      id: string,
      expected: Uint8Array,
      newId: string,
      successor: Uint8Array,
    ) => {
      if (
        records.has(newId) ||
        !Buffer.from(records.get(id) ?? []).equals(expected)
      )
        throw new Error("Queue item changed");
      records.delete(id);
      records.set(newId, successor.slice());
    },
  } as unknown as Parameters<typeof createOfflineSyncCoordinator>[0]["store"];
  const openSession = vi.fn(async () => new Response(null, { status: 503 }));
  const send = vi.fn();
  const session = { read: openSession, write: send } as unknown as Parameters<
    typeof createOfflineSyncCoordinator
  >[0]["session"];
  const coordinator = createOfflineSyncCoordinator({
    gate,
    store,
    session,
    codec,
    actorId: row.actorId,
    ownerId: row.ownerId,
    sessionId: row.sessionId,
  });
  expect(await gate.unlock()).toBe(true);
  return { codec, coordinator, records, openSession, send };
}

it("reconnects independent operations while preserving children of unresolved conflicts", async () => {
  const { codec, coordinator, records, openSession, send } = await openQueue();
  const parent = "2".repeat(32);
  const child = "1".repeat(32);
  const independent = "3".repeat(32);
  records.set(
    parent,
    codec.encode(JSON.stringify({ ...row, state: "conflict" })),
  );
  await expect(
    coordinator.put(child, {
      ...row,
      requestKey: "00000000-0000-4000-8000-000000000093",
      state: "queued",
      dependsOn: [parent],
    }),
  ).resolves.toBe(true);
  await expect(
    coordinator.put(independent, {
      ...row,
      requestKey: "00000000-0000-4000-8000-000000000094",
      state: "queued",
    }),
  ).resolves.toBe(true);

  await expect(coordinator.syncPending()).resolves.toEqual([
    { id: independent, state: "blocked" },
  ]);
  expect(openSession).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
  await expect(coordinator.get(child)).resolves.toMatchObject({
    state: "queued",
  });

  records.set(
    parent,
    codec.encode(JSON.stringify({ ...row, state: "applied" })),
  );
  await expect(coordinator.discard(parent)).resolves.toBe(false);
  await expect(coordinator.syncPending()).resolves.toEqual([
    { id: child, state: "blocked" },
  ]);
  expect(openSession).toHaveBeenCalledTimes(2);
});

it.each(["sending", "uncertain"] as const)(
  "recovers a missing receipt from %s after verifying the same session",
  async (state) => {
    const { codec, coordinator, records, openSession, send } =
      await openQueue();
    const id = "1".repeat(32);
    records.set(id, codec.encode(JSON.stringify({ ...row, state })));
    openSession.mockResolvedValueOnce(
      Response.json({ currentSessionId: row.sessionId }),
    );
    send.mockResolvedValueOnce(
      Response.json({ results: [{ opId, status: "replayed", version: 10 }] }),
    );

    await expect(coordinator.syncPending()).resolves.toEqual([
      { id, state: "applied" },
    ]);
    expect(openSession).toHaveBeenCalledExactlyOnceWith(
      "/api/v1/auth/sessions",
    );
    expect(send).toHaveBeenCalledExactlyOnceWith("/api/v1/sync/operations", {
      operations: [toSyncOperation(row)],
    });
    await expect(coordinator.get(id)).resolves.toMatchObject({
      state: "applied",
    });
  },
);

it("removes a definitively rejected draft instead of sending it again", async () => {
  const { codec, coordinator, records, openSession, send } = await openQueue();
  const id = "1".repeat(32);
  records.set(id, codec.encode(JSON.stringify({ ...row, state: "uncertain" })));
  openSession.mockResolvedValueOnce(
    Response.json({ currentSessionId: row.sessionId }),
  );
  send.mockResolvedValueOnce(
    Response.json({
      results: [{ opId, status: "conflict", code: "IDEMPOTENCY_CONFLICT" }],
    }),
  );

  await expect(coordinator.syncPending()).resolves.toEqual([
    { id, state: "rejected" },
  ]);
  expect(records.has(id)).toBe(false);
  await expect(coordinator.syncPending()).resolves.toEqual([]);
  expect(send).toHaveBeenCalledTimes(1);
});

it("holds deletion until the user confirms a current online impact preview", async () => {
  const { coordinator, openSession, send } = await openQueue();
  const id = "1".repeat(32);
  const draft = { ...row, action: "delete", state: "queued" } as const;
  const impactToken = "a".repeat(64);
  await expect(coordinator.put(id, { ...draft, impactToken })).resolves.toBe(
    false,
  );
  await expect(coordinator.put(id, draft)).resolves.toBe(true);
  await expect(coordinator.syncPending()).resolves.toEqual([]);
  expect(openSession).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();

  function nextPreview() {
    openSession
      .mockResolvedValueOnce(Response.json({ currentSessionId: row.sessionId }))
      .mockResolvedValueOnce(
        Response.json({ id: appointmentId, title: "Ficticia", version: 9 }),
      )
      .mockResolvedValueOnce(
        Response.json({
          version: 9,
          impactToken,
          assignments: [{ completed: false }],
        }),
      );
  }
  nextPreview();
  await expect(coordinator.inspectDeletion(id)).resolves.toEqual({
    version: 9,
    impactToken,
    assignments: 1,
    title: "Ficticia",
  });
  nextPreview();
  await expect(
    coordinator.confirmDeletion(id, {
      confirmed: true,
      version: 9,
      impactToken: "b".repeat(64),
      successorId: "2".repeat(32),
      requestKey,
    }),
  ).resolves.toBe(false);
  nextPreview();
  await expect(
    coordinator.confirmDeletion(id, {
      confirmed: true,
      version: 9,
      impactToken,
      successorId: "2".repeat(32),
      requestKey,
    }),
  ).resolves.toBe(true);
  openSession
    .mockResolvedValueOnce(Response.json({ currentSessionId: row.sessionId }))
    .mockResolvedValueOnce(
      Response.json({ id: appointmentId, version: 9, visibility: "PRIVATE" }),
    );
  send.mockResolvedValueOnce(
    Response.json({ results: [{ opId, status: "applied", version: 10 }] }),
  );
  await expect(coordinator.syncPending()).resolves.toEqual([
    { id, state: "applied" },
  ]);
  expect(send).toHaveBeenCalledExactlyOnceWith("/api/v1/sync/operations", {
    operations: [
      {
        opId,
        action: "deleteTimed",
        payload: {
          appointmentId,
          baseVersion: 9,
          confirmed: true,
          impactToken,
        },
      },
    ],
  });
});

it("replaces an authorized conflicted draft without retaining the previous private data", async () => {
  const { codec, coordinator, records, openSession } = await openQueue();
  const id = "1".repeat(32);
  const successorId = "2".repeat(32);
  records.set(id, codec.encode(JSON.stringify({ ...row, state: "conflict" })));
  openSession
    .mockResolvedValueOnce(Response.json({ currentSessionId: row.sessionId }))
    .mockResolvedValueOnce(
      Response.json({ id: appointmentId, version: 10, visibility: "PRIVATE" }),
    );
  const successor = {
    ...row,
    state: "queued",
    baseVersion: 10,
    requestKey: "00000000-0000-4000-8000-000000000091",
  } as const;
  await expect(
    coordinator.resolveConflict(id, {
      kind: "reprepare",
      confirmed: true,
      successorId,
      successor: { ...successor, baseVersion: 9 },
    }),
  ).resolves.toBe("blocked");
  expect(records.has(id)).toBe(true);
  expect(records.has(successorId)).toBe(false);
  openSession
    .mockResolvedValueOnce(Response.json({ currentSessionId: row.sessionId }))
    .mockResolvedValueOnce(
      Response.json({ id: appointmentId, version: 10, visibility: "PRIVATE" }),
    );
  await expect(
    coordinator.resolveConflict(id, {
      kind: "reprepare",
      confirmed: true,
      successorId,
      successor,
    }),
  ).resolves.toBe("resolved");
  expect(records.has(id)).toBe(false);
  await expect(coordinator.get(successorId)).resolves.toEqual({
    ...successor,
    supersedes: id,
  });
});

it("keeps approval in the vault until the original owner reviews it and submits a valid online code", async () => {
  const { coordinator, openSession, send } = await openQueue();
  const id = "1".repeat(32);
  const requestId = "00000000-0000-4000-8000-000000000042";
  const draft: OfflineApproval = {
    ...row,
    action: "prepareApproval",
    state: "queued",
    requestId,
  };
  await expect(coordinator.put(id, draft)).resolves.toBe(true);
  await expect(coordinator.syncPending()).resolves.toEqual([]);
  await expect(coordinator.sync(id)).resolves.toBe("blocked");
  expect(openSession).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();

  const visible = {
    id: requestId,
    appointmentId,
    ownerId: row.ownerId,
    role: "OWNER",
    status: "PENDING",
    baseVersion: 9,
    versionMatches: true,
    current: { title: "Original" },
    patch: { title: "Solicitud" },
  };
  const session = { read: openSession, write: send } as unknown as Parameters<
    typeof readApprovalPreview
  >[0];
  openSession.mockResolvedValueOnce(
    Response.json({ ...visible, role: "REQUESTER" }),
  );
  await expect(readApprovalPreview(session, draft)).resolves.toBeNull();
  openSession.mockResolvedValueOnce(
    Response.json({ ...visible, versionMatches: false }),
  );
  await expect(readApprovalPreview(session, draft)).resolves.toBeNull();
  openSession.mockResolvedValueOnce(Response.json(visible));
  await expect(readApprovalPreview(session, draft)).resolves.toEqual([
    { field: "title", current: "Original", proposed: "Solicitud" },
  ]);
  const approval = { challengeId: appointmentId, requestKey, code: "ABCDEFGH" };
  await expect(
    confirmOnlineApproval(session, draft, { ...approval, code: "00000000" }),
  ).resolves.toBe("invalid");
  expect(send).not.toHaveBeenCalled();
  send.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(confirmOnlineApproval(session, draft, approval)).resolves.toBe(
    "applied",
  );
  expect(send).toHaveBeenCalledExactlyOnceWith(
    `/api/v1/approval/${requestId}/approve`,
    approval,
  );
});
