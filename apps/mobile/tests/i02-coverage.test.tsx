import {
  createOfflineSyncCoordinator,
  readSyncReceipt,
  readTimedPayload,
  type QueuedOwnedAction,
} from "../src/offline/sync-coordinator";
import { createOfflineGate } from "../src/offline/offline-gate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMobileSttSession } from "../src/stt/mobile-stt-session";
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

describe("I02 mobile transcription session boundary", () => {
  afterEach(() => vi.unstubAllGlobals());

  const sessionId = draft.sessionId;
  const otherSessionId = "00000000-0000-4000-8000-000000000008";
  const transcript = {
    status: "review_required",
    text: "Recordatorio ficticio de laboratorio",
    revision: 1,
  } as const;
  const unavailable = { status: "unavailable" };

  async function mobileSttFixture() {
    const apiOrigin = "https://agenda.example.invalid";
    const accessToken = "A".repeat(43);
    const refreshToken = "E".repeat(43);
    const store = {
      read: vi.fn(async () => refreshToken),
      write: vi.fn(async (_token: string) => {}),
      remove: vi.fn(async () => {}),
    };
    const server = { currentSessionId: sessionId };
    const request = vi.fn(async (url: string, init?: RequestInit) => {
      expect(new URL(url).origin).toBe(apiOrigin);
      const path = new URL(url).pathname;
      if (
        path === "/api/v1/auth/login/verify" ||
        path === "/api/v1/auth/refresh"
      )
        return Response.json({ accessToken, refreshToken });
      expect(path).toBe("/api/v1/auth/sessions");
      expect(new Headers(init?.headers).get("Authorization")).toBe(
        "Bearer " + accessToken,
      );
      return Response.json(server);
    });
    vi.stubGlobal("fetch", request);
    const session = createMobileSttSession(apiOrigin, store);
    expect(
      (
        await session.verify({
          challengeId: draft.requestId,
          attemptToken: "synthetic-attempt",
          code: "123456",
        })
      ).status,
    ).toBe(200);
    expect(store.write.mock.calls).toEqual([[refreshToken]]);
    return { request, server, session, store };
  }

  it("validates the current session on both sides of inference and replaces an older review", async () => {
    const { request, session, store } = await mobileSttFixture();
    const recognize = vi.fn(async (_signal: AbortSignal) => transcript);

    await expect(session.transcribe("", recognize)).resolves.toEqual(
      unavailable,
    );
    await expect(
      session.transcribe(otherSessionId, recognize),
    ).resolves.toEqual(unavailable);
    expect(recognize).not.toHaveBeenCalled();

    request.mockClear();
    await expect(session.transcribe(sessionId, recognize)).resolves.toEqual(
      transcript,
    );
    const [oldReview] = recognize.mock.calls[0];
    expect(recognize.mock.calls).toEqual([[expect.any(AbortSignal)]]);
    expect(oldReview.aborted).toBe(false);
    expect(request.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
      "/api/v1/auth/sessions",
      "/api/v1/auth/sessions",
    ]);

    await expect(session.transcribe(sessionId, recognize)).resolves.toEqual(
      transcript,
    );
    expect(oldReview.aborted).toBe(true);
    const [currentReview] = recognize.mock.calls[1];
    expect(currentReview.aborted).toBe(false);
    session.lock();
    expect(currentReview.aborted).toBe(true);
    expect(store.write).toHaveBeenCalledTimes(1);
  });

  it("rejects concurrent recordings and discards a late transcript after device lock", async () => {
    const { session } = await mobileSttFixture();
    const started = Promise.withResolvers<AbortSignal>();
    const result = Promise.withResolvers<typeof transcript>();
    const pending = session.transcribe(sessionId, (signal) => {
      started.resolve(signal);
      return result.promise;
    });
    const signal = await started.promise;
    const overlapping = vi.fn(async () => transcript);
    await expect(session.transcribe(sessionId, overlapping)).resolves.toEqual(
      unavailable,
    );
    expect(overlapping).not.toHaveBeenCalled();
    session.lock();
    expect(signal.aborted).toBe(true);
    result.resolve(transcript);
    await expect(pending).resolves.toEqual(unavailable);
    await expect(session.transcribe(sessionId, overlapping)).resolves.toEqual(
      unavailable,
    );
    expect(overlapping).not.toHaveBeenCalled();
  });

  it("does not open a new recording when retiring the previous review synchronously locks the device", async () => {
    const { request, session } = await mobileSttFixture();
    await expect(
      session.transcribe(sessionId, async (signal) => {
        signal.addEventListener("abort", () => session.lock(), { once: true });
        return transcript;
      }),
    ).resolves.toEqual(transcript);

    request.mockClear();
    const recognize = vi.fn(async () => transcript);
    await expect(session.transcribe(sessionId, recognize)).resolves.toEqual(
      unavailable,
    );
    expect(request).not.toHaveBeenCalled();
    expect(recognize).not.toHaveBeenCalled();
  });

  it("discards an otherwise valid transcript when post-inference validation sees another session", async () => {
    const { server, session } = await mobileSttFixture();
    const started = Promise.withResolvers<AbortSignal>();
    const result = Promise.withResolvers<typeof transcript>();
    const pending = session.transcribe(sessionId, (signal) => {
      started.resolve(signal);
      return result.promise;
    });
    const signal = await started.promise;
    server.currentSessionId = otherSessionId;
    result.resolve(transcript);
    await expect(pending).resolves.toEqual(unavailable);
    expect(signal.aborted).toBe(true);
  });
});

async function reconnectFixture(actorId = owner, failRemoval = false) {
  type Dependencies = Parameters<typeof createOfflineSyncCoordinator>[0];
  const records = new Map<string, Uint8Array>();
  const purgeSteps: string[] = [];
  const gate = createOfflineGate({
    trustedElapsedMs: async () => 1,
    unlockDevice: async () => true,
    markPurgeRequired: async () => {
      purgeSteps.push("sealed");
    },
    purgeScope: async () => {
      records.clear();
      purgeSteps.push("purged");
    },
  });
  const store = {
    scope: { accountId: actorId, ownerId: owner },
    read: async (_area: string, id: string) => records.get(id)?.slice() ?? null,
    write: async (_area: string, id: string, value: Uint8Array) => {
      records.set(id, value.slice());
    },
    remove: async (_area: string, id: string) => {
      if (failRemoval) throw new Error("Synthetic vault deletion failure");
      records.delete(id);
    },
    removeAndInsert: async (
      id: string,
      expected: Uint8Array,
      nextId: string,
      next: Uint8Array,
    ) => {
      const current = records.get(id);
      if (
        !current ||
        records.has(nextId) ||
        !Buffer.from(current).equals(expected)
      )
        throw new Error("Queue changed");
      records.delete(id);
      records.set(nextId, next.slice());
    },
    list: async () => [...records.keys()].sort(),
  } as unknown as Dependencies["store"];
  const read = vi.fn<Dependencies["session"]["read"]>();
  const write = vi.fn<Dependencies["session"]["write"]>();
  const session = { read, write } as Dependencies["session"];
  const codec = {
    encode: (value: string) => new TextEncoder().encode(value),
    decode: (value: Uint8Array) => new TextDecoder().decode(value),
  };
  const openCoordinator = () =>
    createOfflineSyncCoordinator({
      actorId,
      ownerId: owner,
      sessionId: draft.sessionId,
      gate,
      store,
      session,
      codec,
    });
  expect(await gate.unlock()).toBe(true);
  return { openCoordinator, records, purgeSteps, gate, read, write };
}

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
  const cancel = {
    format: 1,
    actorId: owner,
    ownerId: owner,
    sessionId: draft.sessionId,
    requestKey: draft.requestKey,
    state: "queued",
    action: "cancel",
    appointmentId: draft.appointmentId,
    baseVersion: draft.baseVersion,
  } satisfies QueuedOwnedAction;
  const parent = "2".repeat(32);
  const child = "1".repeat(32);

  it("seals and purges the vault if a definitive rejection cannot be removed", async () => {
    const { openCoordinator, gate, records, purgeSteps, read, write } =
      await reconnectFixture(owner, true);
    const coordinator = openCoordinator();
    await expect(coordinator.put(parent, cancel)).resolves.toBe(true);
    await expect(
      coordinator.put(child, {
        ...cancel,
        requestKey: draft.requestId,
        dependsOn: [parent],
      }),
    ).resolves.toBe(true);
    read
      .mockResolvedValueOnce(
        Response.json({ currentSessionId: cancel.sessionId }),
      )
      .mockResolvedValueOnce(
        Response.json({
          id: cancel.appointmentId,
          version: cancel.baseVersion,
        }),
      );
    write.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(coordinator.syncPending()).resolves.toEqual([
      { id: parent, state: "blocked" },
    ]);
    expect(gate.getState()).toBe("locked");
    expect(purgeSteps).toEqual(["sealed", "purged"]);
    expect(records.size).toBe(0);
    await expect(gate.unlock()).resolves.toBe(true);
    await expect(openCoordinator().syncPending()).resolves.toEqual([]);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("requires a fresh deletion review and replaces a stale queued operation before sending it", async () => {
    const { openCoordinator, read, write } = await reconnectFixture();
    const coordinator = openCoordinator();
    const deletion = {
      ...cancel,
      action: "delete",
    } satisfies QueuedOwnedAction;
    const impactToken = "a".repeat(64);
    const version = cancel.baseVersion + 1;
    const path = `/api/v1/appointments/${cancel.appointmentId}`;
    read.mockImplementation(async (url) => {
      if (url === "/api/v1/auth/sessions")
        return Response.json({ currentSessionId: cancel.sessionId });
      if (url === path)
        return Response.json({
          id: cancel.appointmentId,
          version,
          title: "Cita de ensayo",
        });
      if (url === path + "/deletion-preview")
        return Response.json({
          version,
          impactToken,
          assignments: [{ completed: false }],
        });
      throw new Error("Unexpected read");
    });

    expect(await coordinator.put(parent, deletion)).toBe(true);
    await expect(coordinator.syncPending()).resolves.toEqual([]);
    expect(read).not.toHaveBeenCalled();
    await expect(coordinator.inspectDeletion(parent)).resolves.toEqual({
      version,
      impactToken,
      assignments: 1,
      title: "Cita de ensayo",
    });
    const choice = {
      confirmed: true as const,
      version,
      impactToken,
      successorId: child,
      requestKey: draft.requestId,
    };
    await expect(
      coordinator.confirmDeletion(parent, { ...choice, version: version - 1 }),
    ).resolves.toBe(false);
    await expect(
      coordinator.confirmDeletion(parent, {
        ...choice,
        impactToken: "b".repeat(64),
      }),
    ).resolves.toBe(false);
    expect(await coordinator.get(parent)).toEqual(deletion);
    expect(await coordinator.list()).toEqual([parent]);

    await expect(coordinator.confirmDeletion(parent, choice)).resolves.toBe(
      true,
    );
    expect(await coordinator.list()).toEqual([child]);
    expect(await coordinator.get(child)).toMatchObject({
      state: "queued",
      supersedes: parent,
      baseVersion: version,
      requestKey: choice.requestKey,
      impactToken,
    });
    expect(write).not.toHaveBeenCalled();
    write.mockResolvedValueOnce(
      Response.json({
        results: [
          { opId: choice.requestKey, status: "applied", version: version + 1 },
        ],
      }),
    );
    await expect(coordinator.syncPending()).resolves.toEqual([
      { id: child, state: "applied" },
    ]);
    expect(write).toHaveBeenCalledExactlyOnceWith("/api/v1/sync/operations", {
      operations: [
        {
          opId: choice.requestKey,
          action: "deleteTimed",
          payload: {
            appointmentId: cancel.appointmentId,
            baseVersion: version,
            impactToken,
            confirmed: true,
          },
        },
      ],
    });
  });

  it("keeps a changed comment in conflict and exposes only the current author's server version", async () => {
    const commentId = "00000000-0000-4000-8000-000000000014";
    const cursor = "00000000-0000-4000-8000-000000000015";
    const { openCoordinator, read, write } = await reconnectFixture();
    const coordinator = openCoordinator();
    const edit = {
      ...cancel,
      action: "editComment",
      commentId,
      commentVersion: 1,
      text: "Cambio pendiente ficticio",
    } satisfies QueuedOwnedAction;
    expect(await coordinator.put(parent, edit)).toBe(true);
    const sessionReceipt = () =>
      Response.json({ currentSessionId: cancel.sessionId });
    const appointment = () =>
      Response.json({
        id: cancel.appointmentId,
        version: 5,
        title: "Cita ficticia",
      });
    read
      .mockResolvedValueOnce(sessionReceipt())
      .mockResolvedValueOnce(appointment());
    await expect(coordinator.sync(parent)).resolves.toBe("conflict");

    const comment = {
      id: commentId,
      text: "Comentario actual de prueba",
      version: 2,
    };
    for (const authorId of [draft.requestId, owner]) {
      read
        .mockResolvedValueOnce(sessionReceipt())
        .mockResolvedValueOnce(appointment());
      read.mockResolvedValueOnce(
        Response.json({ items: [], nextCursor: cursor }),
      );
      read.mockResolvedValueOnce(
        Response.json({ items: [{ ...comment, authorId }], nextCursor: null }),
      );
      const inspected = await coordinator.inspectConflict(parent);
      if (authorId === owner) {
        expect(inspected).toMatchObject({
          version: 5,
          commentVersion: 2,
          comment,
        });
      } else expect(inspected).toBeNull();
    }
    expect(read).toHaveBeenCalledWith(
      `/api/v1/appointments/${cancel.appointmentId}/comments/page/${cursor}`,
    );
    expect(await coordinator.get(parent)).toMatchObject({
      state: "conflict",
      text: edit.text,
    });
    expect(write).not.toHaveBeenCalled();
  });

  it("replays only the original envelope after backgrounding while a write is in flight", async () => {
    const { openCoordinator, gate, read, write } = await reconnectFixture();
    const active = openCoordinator();
    const started = Promise.withResolvers<unknown>();
    const response = Promise.withResolvers<Response>();
    const sessionRead = () =>
      Response.json({ currentSessionId: cancel.sessionId });
    const detail = () =>
      Response.json({ id: cancel.appointmentId, version: cancel.baseVersion });
    read.mockResolvedValueOnce(sessionRead()).mockResolvedValueOnce(detail());
    write.mockImplementationOnce(async (_path, body) => {
      started.resolve(body);
      return response.promise;
    });
    expect(await active.put(parent, cancel)).toBe(true);
    const successor = {
      ...cancel,
      action: "createComment",
      text: "Nota sintética posterior",
      baseVersion: 5,
      requestKey: draft.requestId,
      dependsOn: [parent],
    } satisfies QueuedOwnedAction;
    expect(await active.put(child, successor)).toBe(true);
    const result = active.syncPending();
    const envelope = await started.promise;
    active.stop();
    gate.lock();
    response.resolve(
      Response.json({
        results: [{ opId: cancel.requestKey, status: "applied", version: 5 }],
      }),
    );
    await expect(result).resolves.toEqual([{ id: parent, state: "uncertain" }]);
    expect(write).toHaveBeenCalledTimes(1);
    expect(await gate.unlock()).toBe(true);
    const resumed = openCoordinator();
    expect(await resumed.get(parent)).toMatchObject({ state: "sending" });
    expect(await resumed.get(child)).toMatchObject({ state: "queued" });

    read.mockClear();
    read.mockImplementation(async (path) => {
      if (path === "/api/v1/auth/sessions") return sessionRead();
      if (path.endsWith("/comments"))
        return Response.json({ items: [], nextCursor: null });
      return Response.json({ id: cancel.appointmentId, version: 5 });
    });
    write.mockResolvedValueOnce(
      Response.json({
        results: [{ opId: cancel.requestKey, status: "replayed", version: 5 }],
      }),
    );
    write.mockResolvedValueOnce(
      Response.json({
        results: [
          {
            opId: successor.requestKey,
            status: "applied",
            resultId: "00000000-0000-4000-8000-000000000011",
            version: 1,
          },
        ],
      }),
    );
    await expect(resumed.syncPending()).resolves.toEqual([
      { id: parent, state: "applied" },
      { id: child, state: "applied" },
    ]);
    expect(write.mock.calls[1]).toEqual(["/api/v1/sync/operations", envelope]);
    expect(write.mock.calls[2][1]).toMatchObject({
      operations: [{ opId: successor.requestKey }],
    });
    expect(read.mock.calls[0][0]).toBe("/api/v1/auth/sessions");
    expect(read.mock.calls[1][0]).toBe("/api/v1/auth/sessions");
  });

  it.each(["expired-session", "changed-session", "revoked-during-write"])(
    "seals and purges the queue on %s",
    async (reason) => {
      const { openCoordinator, gate, records, purgeSteps, read, write } =
        await reconnectFixture();
      const coordinator = openCoordinator();
      expect(await coordinator.put(parent, cancel)).toBe(true);
      if (reason === "expired-session")
        read.mockResolvedValueOnce(new Response(null, { status: 401 }));
      else if (reason === "changed-session")
        read.mockResolvedValueOnce(
          Response.json({ currentSessionId: draft.requestId }),
        );
      else {
        read.mockResolvedValueOnce(
          Response.json({ currentSessionId: cancel.sessionId }),
        );
        read.mockResolvedValueOnce(
          Response.json({
            id: cancel.appointmentId,
            version: cancel.baseVersion,
          }),
        );
        write.mockResolvedValueOnce(new Response(null, { status: 401 }));
      }
      await expect(coordinator.syncPending()).resolves.toEqual([
        { id: parent, state: "blocked" },
      ]);
      expect(purgeSteps).toEqual(["sealed", "purged"]);
      expect(gate.getState()).toBe("locked");
      expect(records.size).toBe(0);
      expect(write).toHaveBeenCalledTimes(
        reason === "revoked-during-write" ? 1 : 0,
      );
      await expect(coordinator.syncPending()).resolves.toEqual([]);
    },
  );

  it("rejects repeated cursor pages before sending a delegated change", async () => {
    const actor = "00000000-0000-4000-8000-000000000012";
    const cursor = "00000000-0000-4000-8000-000000000013";
    const { openCoordinator, read, write } = await reconnectFixture(actor);
    const coordinator = openCoordinator();
    const delegated = {
      ...cancel,
      actorId: actor,
      action: "delegatedChange",
      patch: { title: "Propuesta sintética" },
    } satisfies QueuedOwnedAction;
    expect(await coordinator.put(parent, delegated)).toBe(true);
    read.mockResolvedValueOnce(
      Response.json({ currentSessionId: cancel.sessionId }),
    );
    read.mockResolvedValueOnce(
      Response.json({ items: [], nextCursor: cursor }),
    );
    read.mockResolvedValueOnce(
      Response.json({ items: [], nextCursor: cursor }),
    );
    await expect(coordinator.sync(parent)).resolves.toBe("blocked");
    expect(write).not.toHaveBeenCalled();
    expect(await coordinator.get(parent)).toMatchObject({ state: "queued" });

    read.mockResolvedValueOnce(
      Response.json({ currentSessionId: cancel.sessionId }),
    );
    read.mockResolvedValueOnce(
      Response.json({ items: [], nextCursor: cursor }),
    );
    read.mockResolvedValueOnce(
      Response.json({
        items: [
          {
            ownerId: owner,
            assistantId: actor,
            role: "ASSISTANT",
            revision: 2,
          },
        ],
        nextCursor: null,
      }),
    );
    read.mockResolvedValueOnce(
      Response.json({
        id: cancel.appointmentId,
        ownerId: owner,
        version: cancel.baseVersion,
      }),
    );
    write.mockResolvedValueOnce(
      Response.json({
        results: [
          {
            opId: cancel.requestKey,
            status: "applied",
            resultId: draft.requestId,
            expiresAt: "2027-01-12T00:00:00Z",
          },
        ],
      }),
    );
    await expect(coordinator.sync(parent)).resolves.toBe("submitted");
    expect(await coordinator.get(parent)).toMatchObject({
      state: "submitted",
      resultId: draft.requestId,
    });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("sends offline completion only after finding the current actor's acknowledged assignment", async () => {
    const actorId = "00000000-0000-4000-8000-000000000012";
    const assignmentId = "00000000-0000-4000-8000-000000000013";
    const cursor = "00000000-0000-4000-8000-000000000014";
    const { openCoordinator, read, write } = await reconnectFixture(actorId);
    const coordinator = openCoordinator();
    const row = {
      ...cancel,
      actorId,
      assignmentId,
      action: "completeAssignment",
    } satisfies QueuedOwnedAction;
    await expect(coordinator.put(parent, row)).resolves.toBe(true);
    const scope = () => Response.json({ currentSessionId: row.sessionId });
    const detail = () =>
      Response.json({
        id: row.appointmentId,
        ownerId: owner,
        assignmentId,
        version: row.baseVersion,
      });
    const assignmentPage = (assigneeId: string, acknowledgment: string) =>
      Response.json({
        revision: row.baseVersion,
        items: [
          { id: assignmentId, assigneeId, acknowledgment, completedAt: null },
        ],
        nextCursor: null,
      });
    for (const response of [
      assignmentPage(actorId, "pending"),
      assignmentPage(owner, "acknowledged"),
    ]) {
      read
        .mockResolvedValueOnce(scope())
        .mockResolvedValueOnce(detail())
        .mockResolvedValueOnce(response);
      await expect(coordinator.sync(parent)).resolves.toBe("blocked");
      expect(write).not.toHaveBeenCalled();
      await expect(coordinator.get(parent)).resolves.toEqual(row);
    }
    read
      .mockResolvedValueOnce(scope())
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(
        Response.json({
          revision: row.baseVersion,
          items: [],
          nextCursor: cursor,
        }),
      )
      .mockResolvedValueOnce(assignmentPage(actorId, "acknowledged"));
    write.mockResolvedValueOnce(
      Response.json({
        results: [
          { opId: row.requestKey, status: "applied", version: row.baseVersion },
        ],
      }),
    );
    await expect(coordinator.sync(parent)).resolves.toBe("applied");
    expect(read).toHaveBeenLastCalledWith(
      `/api/v1/appointments/${row.appointmentId}/assignments/page/${cursor}`,
    );
    expect(write).toHaveBeenCalledExactlyOnceWith("/api/v1/sync/operations", {
      operations: [
        {
          opId: row.requestKey,
          action: "completeAssignment",
          payload: { assignmentId, revision: row.baseVersion, confirmed: true },
        },
      ],
    });
  });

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

// The emulator has a dedicated entry point that installs its own fetch handler.
import { mount } from "./coverage-mobile-controls";
import entryTraces from "../../../docs/operacion/evidencias/I02/entradas/entry.json";
const lab = vi.hoisted(() => ({ register: vi.fn() }));
vi.mock("expo", () => ({ registerRootComponent: lab.register }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => {}),
}));
vi.mock("../src/MobileApp", () => ({ MobileApp: () => null }));
describe("I02 mobile entry points", () => {
  afterEach(() => vi.unstubAllEnvs());
  for (const [name, steps] of Object.entries(entryTraces))
    it("entry " + name, async () => {
      vi.resetModules();
      const origin = "https://agenda.example.invalid";
      const first = steps[0][1];
      if (first === "configured" || first === "unset") {
        vi.stubEnv(
          "EXPO_PUBLIC_API_ORIGIN",
          first === "unset" ? undefined : origin,
        );
        const { default: App } = await import("../App");
        const { MobileApp } = await import("../src/MobileApp");
        const view = await mount(App);
        expect(view.child(MobileApp)?.apiOrigin).toBe(
          first === "unset" ? "" : origin,
        );
        return;
      }
      vi.stubGlobal("fetch", vi.fn());
      await import("../.maestro/agenda/fixture");
      expect(lab.register).toHaveBeenCalledTimes(1);
      const view = await mount(lab.register.mock.calls[0][0]);
      expect(view.contents()).toContain("Laboratorio M02");
      let bearer = "",
        refresh = "",
        id = "",
        notice = "";
      let change: Record<string, unknown> = {};
      const api = async (
        path: string,
        status: number,
        body?: object,
        token = bearer,
      ) => {
        const res = await fetch(origin + "/api/v1/" + path, {
          headers: { Authorization: "Bearer " + token },
          body: JSON.stringify(body),
        });
        expect(res.status, path).toBe(status);
        return res;
      };
      const login = { email: "demo@example.invalid", password: "demo" };
      const detail = () => "appointments/" + id;
      const read = async () => (await api(detail(), 200)).json();
      for (const [, step] of steps) {
        switch (step) {
          case "denied":
            expect((await fetch("https://other.invalid/")).status).toBe(403);
            await api("appointments/list", 401);
            await api("auth/refresh", 401, { refreshToken: "unknown" });
            break;
          case "invalid":
            await api("auth/login", 401, { ...login, password: "no" });
            await api("auth/login", 401, {});
            await api("auth/login/verify", 401, {
              code: "ABCDEFGH",
              challengeId: "no",
            });
            break;
          case "challenge":
            expect(await (await api("auth/login", 202, login)).json()).toEqual({
              challengeId: "lab",
              attemptToken: "synthetic",
            });
            break;
          case "signed": {
            const tokens = await (
              await api("auth/login/verify", 200, {
                code: "ABCDEFGH",
                challengeId: "lab",
              })
            ).json();
            bearer = tokens.accessToken;
            refresh = tokens.refreshToken;
            expect(bearer).toHaveLength(43);
            await api("auth/sessions", 401, undefined, "bad");
            expect(
              await (await api("auth/sessions", 200)).json(),
            ).toMatchObject({ sessions: [] });
            break;
          }
          case "rotated": {
            const next = await (
              await api("auth/refresh", 200, { refreshToken: refresh })
            ).json();
            expect(next.refreshToken).not.toBe(refresh);
            await api("auth/refresh", 401, { refreshToken: refresh });
            refresh = next.refreshToken;
            bearer = next.accessToken;
            break;
          }
          case "logout":
            await api("auth/logout", 204, { refreshToken: refresh });
            await api("auth/sessions", 401);
            break;
          case "notices": {
            const items = (await (await api("notifications/", 200)).json())
              .items;
            expect(items[0].kind).toBe("ASSIGNMENT_CREATED");
            notice = "notifications/" + items[0].id + "/assigned-appointment";
            expect(await (await api(notice, 200)).json()).toMatchObject({
              title: "Detalle ficticio M02",
            });
            await api("push-devices/test", 403);
            await api("unknown", 404);
            break;
          }
          case "revoked":
            await view.press("Revocar acceso ficticio");
            expect(view.contents()).toContain("Acceso ficticio revocado");
            await api("notifications/", 403);
            await api(notice, 403);
            break;
          case "agenda": {
            const list = await (await api("appointments/list", 200)).json();
            const item = list.items[0];
            id = item.id;
            expect(await read()).toEqual(item);
            expect(item.version).toBe(1);
            const end = new Date(
              Date.parse(item.startsAt) + 1000,
            ).toISOString();
            const search = async (rangeStart: string, rangeEnd: string) =>
              (
                await (
                  await api("appointment-search/", 200, {
                    type: "TIMED",
                    rangeStart,
                    rangeEnd,
                  })
                ).json()
              ).items;
            expect(await search(item.startsAt, end)).toEqual([item]);
            expect(await search(end, end)).toEqual([]);
            expect(await search(item.startsAt, item.startsAt)).toEqual([]);
            expect(
              await (await api("appointments/civil/range/week", 200)).json(),
            ).toEqual({ items: [], nextCursor: null });
            change = {
              title: "Cambio",
              requestKey: "00000000-0000-4000-8000-000000000099",
              baseVersion: 1,
              discardReminders: true,
              reason: item.reason,
              place: item.place,
              modality: item.modality,
              meetingLink: null,
              phoneNumber: null,
              priority: item.priority,
              visibility: item.visibility,
              timeZone: item.timeZone,
              startsAt: item.startsAt,
            };
            break;
          }
          case "rejected":
            for (const patch of [
              { requestKey: null },
              { requestKey: "bad" },
              { title: 1 },
              { title: " " },
              { place: "otra" },
            ])
              await api(detail() + "/edit", 400, { ...change, ...patch });
            await api(detail() + "/edit", 412, { ...change, baseVersion: 0 });
            expect((await read()).version).toBe(1);
            break;
          case "edited":
            await api(detail() + "/edit", 200, change);
            expect(await read()).toMatchObject({ title: "Cambio", version: 2 });
            break;
          case "replayed":
            await api(detail() + "/edit", 200, change);
            expect((await read()).version).toBe(2);
            break;
          case "conflict":
            await api(detail() + "/edit", 409, { ...change, title: "Otro" });
            expect(await read()).toMatchObject({ title: "Cambio", version: 2 });
            break;
          default:
            throw Error(step);
        }
      }
    });
});
