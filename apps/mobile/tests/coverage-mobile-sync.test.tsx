import { expect, it, vi } from "vitest";
import {
  createOfflineSyncCoordinator,
  toSyncOperation,
  type QueuedOwnedAction as Row,
} from "../src/offline/sync-coordinator";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/sync.json";
const uuid = (n: number) =>
  String(n).repeat(8) + "-1111-4111-8111-111111111111";
const actorId = uuid(1),
  sessionId = uuid(2),
  requestKey = uuid(3),
  calendarId = uuid(4),
  appointmentId = uuid(5),
  other = uuid(6),
  reference = uuid(7),
  cursor = uuid(8),
  newKey = uuid(9);
const id = "a".repeat(32),
  next = "b".repeat(32),
  impactToken = "c".repeat(64);
const shared = {
  format: 1 as const,
  actorId,
  ownerId: actorId,
  sessionId,
  requestKey,
  state: "queued" as const,
};
const basic = { ...shared, appointmentId, baseVersion: 2 };
const baseText = { title: "Cita", reason: "Control", place: "Sala" };
const payload = {
  ...baseText,
  timeZone: "UTC",
  modality: "VIRTUAL",
  priority: "NORMAL",
  visibility: "PRIVATE",
  startsAt: "2030-01-01T00:00:00Z",
};
const rows: Row[] = [
  { ...shared, action: "create", payload, calendarId },
  { ...basic, action: "edit", payload, baseText },
  { ...basic, action: "cancel" },
  { ...basic, action: "prepareDelegation", assigneeId: other },
  { ...basic, action: "acknowledge", assignmentId: reference, ownerId: other },
  {
    ...basic,
    action: "completeAssignment",
    assignmentId: reference,
    ownerId: other,
  },
  { ...basic, action: "createComment", text: "Hola", ownerId: other },
  {
    ...basic,
    action: "editComment",
    text: "Hola",
    commentId: reference,
    commentVersion: 1,
    ownerId: other,
  },
  {
    ...basic,
    action: "delegatedChange",
    ownerId: other,
    patch: { title: "Nueva" },
  },
  { ...basic, action: "delete" },
  { ...basic, action: "prepareApproval", requestId: reference },
];
const envelope = {
  create: "createTimed",
  edit: "editTimed",
  cancel: "cancelTimed",
  prepareDelegation: "prepareDelegation",
  acknowledge: "acknowledgeAssignment",
  completeAssignment: "completeAssignment",
  createComment: "createComment",
  editComment: "editComment",
  delegatedChange: "requestChange",
  delete: "deleteTimed",
  prepareApproval: "prepareApproval",
};
const codec = {
  encode: (value: string) => new TextEncoder().encode(value),
  decode: (value: Uint8Array) => new TextDecoder().decode(value),
};
function fixture(ownerId: string) {
  const memory = new Map<string, Uint8Array>();
  const gate = {
    getState: () => "open",
    purgeScope: vi.fn(async () => {
      memory.clear();
      return true;
    }),
    read: vi.fn(async (run: () => Promise<Uint8Array>) =>
      run().catch(() => null),
    ),
    write: vi.fn(async (run: () => Promise<void>) => {
      try {
        await run();
        return true;
      } catch {
        return false;
      }
    }),
  };
  const store = {
    scope: { accountId: actorId, ownerId },
    read: async (_: string, k: string) => memory.get(k)?.slice() ?? null,
    write: async (_: string, k: string, b: Uint8Array) => {
      memory.set(k, b.slice());
    },
    list: async () => Array.from(memory.keys()),
    remove: async (_: string, k: string) => {
      memory.delete(k);
    },
    removeIfUnchanged: async (k: string, bytes: Uint8Array) => {
      if (codec.decode(memory.get(k)!) !== codec.decode(bytes))
        throw Error("changed");
      memory.delete(k);
    },
    removeAndInsert: async (
      k: string,
      b: Uint8Array,
      n: string,
      value: Uint8Array,
    ) => {
      await store.removeIfUnchanged(k, b);
      memory.set(n, value.slice());
    },
  };
  const read = vi.fn(),
    write = vi.fn();
  const api = createOfflineSyncCoordinator({
    gate,
    store,
    codec,
    session: { read, write },
    actorId,
    ownerId,
    sessionId,
  } as unknown as Parameters<typeof createOfflineSyncCoordinator>[0]);
  return { api, read, write, memory, gate };
}
const ok = (row: Row, status = "applied") => ({
  results: [
    {
      opId: requestKey,
      status,
      version:
        row.action === "createComment"
          ? 1
          : row.action === "editComment" ||
              row.action === "acknowledge" ||
              row.action === "completeAssignment"
            ? 2
            : 3,
      resultId: reference,
      expiresAt: "2030-01-02T00:00:00Z",
    },
  ],
});
const http = (status: number) => new Response(null, { status });
type Scenario = keyof typeof traces;
type Example = {
  patch?: unknown;
  variant?: string;
  stage?: string;
  value?: unknown;
};
async function replay(
  scenario: Scenario,
  row: Row,
  { patch, variant, stage, value }: Example = {},
) {
  const { api, read, write, memory, gate } = fixture(row.ownerId);
  const sessionPath = "/api/v1/auth/sessions",
    server = Promise.withResolvers<Response | null>(),
    began = Promise.withResolvers<void>();
  let failure = "",
    version = 2;
  const stored = (k = id) =>
    memory.has(k) ? JSON.parse(codec.decode(memory.get(k)!)) : null;
  read.mockImplementation(async (path: string) => {
    const kind =
      path === sessionPath
        ? "session"
        : path.endsWith("/list")
          ? "calendar"
          : path.includes("assistant-links")
            ? "link"
            : path.includes("/comments")
              ? "comment"
              : path.includes("/assignments")
                ? "assignment"
                : path.includes("deletion-preview")
                  ? "preview"
                  : "detail";
    if (failure === kind) {
      if (value === "offline") return null;
      if (value === "throw") throw Error("offline");
      if (typeof value === "number") return http(value);
      return Response.json(value);
    }
    if (kind === "session")
      return Response.json({ currentSessionId: sessionId });
    if (kind === "calendar") return Response.json({ calendarId });
    if (kind === "preview")
      return Response.json({
        version,
        impactToken,
        assignments: [{ completed: false }],
      });
    if (kind === "detail")
      return Response.json({
        ...payload,
        id: appointmentId,
        ownerId: row.ownerId,
        assignmentId: reference,
        version,
      });
    const item =
      kind === "link"
        ? {
            ownerId: other,
            assistantId: actorId,
            role: "ASSISTANT",
            revision: 1,
          }
        : kind === "comment"
          ? { id: reference, authorId: actorId, text: "Actual", version: 1 }
          : {
              id: reference,
              assigneeId: actorId,
              acknowledgment: "acknowledged",
              completedAt: null,
            };
    return Response.json({
      items: path.endsWith(cursor) ? [item] : [{ id: other }],
      nextCursor: path.endsWith(cursor) ? null : cursor,
      revision: version,
    });
  });
  let sending!: ReturnType<typeof api.sync>;
  for (const [action] of traces[scenario]) {
    switch (action) {
      case "invalid":
        expect(await api.put(id, { ...row, ...(patch as object) } as Row)).toBe(
          false,
        );
        expect(memory.size).toBe(0);
        expect(write).not.toHaveBeenCalled();
        break;
      case "put":
        expect(await api.put(id, row)).toBe(true);
        expect(await api.get(id)).toEqual(row);
        expect(await api.list()).toEqual([id]);
        expect(await api.put(id, row)).toBe(false);
        expect(write).not.toHaveBeenCalled();
        break;
      case "discard":
        expect(await api.discard(id)).toBe(true);
        expect(await api.list()).toEqual([]);
        break;
      case "depend":
        expect(
          await api.put(next, { ...row, requestKey: newKey, dependsOn: [id] }),
        ).toBe(true);
        expect(await api.discard(id)).toBe(false);
        expect(await api.sync(next)).toBe("blocked");
        expect(write).not.toHaveBeenCalled();
        break;
      case "stop":
        api.stop();
        expect(await api.list()).toEqual([]);
        expect(await api.get(id)).toBeNull();
        expect(await api.sync(id)).toBe("blocked");
        expect(write).not.toHaveBeenCalled();
        break;
      case "preview":
        expect(await api.inspectDeletion(id)).toEqual({
          version,
          impactToken,
          title: "Cita",
          assignments: 1,
        });
        expect(await api.syncPending()).toEqual([]);
        break;
      case "obsolete":
      case "confirm":
        expect(
          await api.confirmDeletion(id, {
            version,
            impactToken: action === "confirm" ? impactToken : "d".repeat(64),
            confirmed: true,
            successorId: next,
            requestKey: newKey,
          }),
        ).toBe(action === "confirm");
        expect(stored().impactToken).toBe(
          action === "confirm" ? impactToken : undefined,
        );
        expect(write).not.toHaveBeenCalled();
        break;
      case "blocked":
      case "revoked":
        failure = stage ?? "";
        expect(await api.sync(id)).toBe("blocked");
        expect(write).not.toHaveBeenCalled();
        expect(gate.purgeScope).toHaveBeenCalledTimes(
          action === "revoked" ? 1 : 0,
        );
        if (action === "revoked") expect(memory.size).toBe(0);
        else expect(stored().state).toBe("queued");
        break;
      case "conflict":
        version = 3;
        expect(await api.sync(id)).toBe("conflict");
        expect(stored().state).toBe("conflict");
        expect(await api.discard(id)).toBe(false);
        expect(write).not.toHaveBeenCalled();
        break;
      case "lost":
        failure = stage!;
        expect(await api.inspectConflict(id)).toBeNull();
        expect(stored().state).toBe("conflict");
        break;
      case "inspect":
        expect(await api.inspectConflict(id)).toMatchObject({
          version: 3,
          appointment: { id: appointmentId, title: "Cita" },
        });
        expect(write).not.toHaveBeenCalled();
        break;
      case "keep":
        expect(
          await api.resolveConflict(id, {
            kind: "keepServer",
            confirmed: true,
          }),
        ).toBe("resolved");
        expect(memory.size).toBe(0);
        expect(write).not.toHaveBeenCalled();
        break;
      case "replace":
      case "deny": {
        const successor = {
          ...row,
          baseVersion: 3,
          requestKey: newKey,
          ...(patch as object),
        } as Row;
        expect(
          await api.resolveConflict(id, {
            kind: "reprepare",
            confirmed: true,
            successorId: next,
            successor,
          }),
        ).toBe(action === "deny" ? "blocked" : "resolved");
        expect(write).not.toHaveBeenCalled();
        if (action === "deny") {
          expect(stored().state).toBe("conflict");
          expect(stored(next)).toBeNull();
        } else {
          expect(stored()).toBeNull();
          expect(stored(next)).toEqual({ ...successor, supersedes: id });
          expect(await api.discard(next)).toBe(false);
        }
        break;
      }
      case "send": {
        write.mockImplementationOnce(() => {
          began.resolve();
          return server.promise;
        });
        sending = api.sync(id);
        await Promise.race([sending, began.promise]);
        expect(stored().state).toBe("sending");
        expect(read.mock.calls[0]).toEqual([sessionPath]);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/sync/operations",
          { operations: [toSyncOperation(row)] },
        );
        const operation = write.mock.calls[0][1].operations[0];
        expect(operation.action).toBe(envelope[row.action]);
        expect(operation.opId).toBe(requestKey);
        expect(operation.payload).not.toHaveProperty("actorId");
        if (row.action === "create")
          expect(operation.payload).toEqual({ ...row.payload, calendarId });
        if (row.action === "delegatedChange")
          expect(operation.payload).toEqual({
            appointmentId,
            baseVersion: 2,
            patch: row.patch,
          });
        if (row.action === "editComment")
          expect(operation.payload).toEqual({
            appointmentId,
            appointmentVersion: 2,
            text: row.text,
            commentVersion: 1,
            commentId: reference,
          });
        break;
      }
      case "apply":
        server.resolve(Response.json(ok(row)));
        expect(await sending).toBe(
          row.action === "delegatedChange" ? "submitted" : "applied",
        );
        expect(stored().state).toBe(
          row.action === "delegatedChange" ? "submitted" : "applied",
        );
        if (["create", "createComment", "delegatedChange"].includes(row.action))
          expect(stored().resultId).toBe(reference);
        expect(await api.syncPending()).toEqual([]);
        expect(write).toHaveBeenCalledOnce();
        break;
      case "refuse":
        server.resolve(
          typeof value === "number"
            ? http(value)
            : Response.json({
                results: [{ opId: requestKey, ...(value as object) }],
              }),
        );
        expect(await sending).toBe("rejected");
        expect(memory.size).toBe(0);
        break;
      case "expire":
        server.resolve(http(401));
        expect(await sending).toBe("blocked");
        expect(gate.purgeScope).toHaveBeenCalledOnce();
        break;
      case "interrupt":
        api.stop();
        server.resolve(Response.json(ok(row)));
        expect(await sending).toBe("uncertain");
        expect(stored().state).toBe("sending");
        break;
      case "uncertain":
        if (variant === "error") server.reject(Error("offline"));
        else
          server.resolve(
            variant === "null"
              ? null
              : variant === "503"
                ? http(503)
                : Response.json(value),
          );
        expect(await sending).toBe("uncertain");
        expect(stored().state).toBe("uncertain");
        expect(await api.discard(id)).toBe(false);
        break;
      case "replay":
        write.mockResolvedValueOnce(Response.json(ok(row, "replayed")));
        expect(await api.syncPending()).toEqual([
          {
            id,
            state: row.action === "delegatedChange" ? "submitted" : "applied",
          },
        ]);
        expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        break;
      default:
        throw Error(action);
    }
  }
}
for (const [index, row] of rows.entries()) {
  const test = (scenario: Scenario, examples: Example[] = [{}]) => {
    for (const [i, e] of examples.entries())
      it([row.action, scenario, i].join(" "), () => replay(scenario, row, e));
  };
  test("Discarded");
  test("Stopped");
  test("Waiting");
  const invalid: object[] =
    index === 0
      ? [
          { format: 2 },
          { extra: true },
          { state: "unknown" },
          { sessionId: other },
          { actorId: "bad" },
          { requestKey: "bad" },
          { state: "sending" },
          { resolution: {} },
          { supersedes: "bad" },
          { dependsOn: "bad" },
          { dependsOn: [id] },
          { dependsOn: [next, next] },
          { dependsOn: ["bad"] },
          { dependsOn: [next] },
          { state: "resolved" },
          { state: "resolved", resolution: { choice: "other" } },
          {
            state: "resolved",
            resolution: { choice: "keepServer", successorId: id },
          },
          {
            state: "resolved",
            resolution: { choice: "reprepare", successorId: "invalid" },
          },
        ]
      : [{ extra: true }];
  if (row.action !== "create")
    invalid.push(
      { appointmentId: null },
      { appointmentId: "bad" },
      { baseVersion: 0 },
      { baseVersion: 1.2 },
      { baseVersion: 2147483647 },
    );
  if (row.action === "delegatedChange")
    invalid.push(
      { ownerId: actorId },
      { patch: null },
      { patch: [] },
      { patch: {} },
      { patch: { title: " " } },
      { patch: { reason: 42 } },
      { patch: { address: "bad" } },
      { patch: { place: "a".repeat(4097) } },
      { state: "submitted" },
      { state: "applied" },
      { resultId: other },
    );
  if (row.action === "createComment" || row.action === "editComment")
    invalid.push(
      { text: 42 },
      { text: " " },
      { text: "x".repeat(4097) },
      ...(row.action === "editComment"
        ? [
            { commentId: "bad" },
            { commentVersion: 0 },
            { commentVersion: 2147483647 },
          ]
        : [{ resultId: other }, { state: "applied" }]),
    );
  if (row.action === "prepareApproval")
    invalid.push({ requestId: "bad" }, { ownerId: other });
  if (row.action === "prepareDelegation")
    invalid.push({ assigneeId: "bad" }, { ownerId: other });
  if (row.action === "acknowledge" || row.action === "completeAssignment")
    invalid.push({ assignmentId: "bad" }, { assignmentId: null });
  if (row.action === "edit")
    invalid.push(
      { baseText: null },
      { baseText: {} },
      { baseText: { ...baseText, place: 2 } },
      { baseText: { ...baseText, title: "x".repeat(4097) } },
    );
  if (row.action === "delete")
    invalid.push({ impactToken }, { impactToken: "bad" });
  if (row.action === "create")
    invalid.push(
      { calendarId: "bad" },
      { resultId: other },
      { state: "applied" },
    );
  if (row.action === "create" || row.action === "edit") {
    invalid.push(
      { payload: null },
      { payload: [] },
      ...[
        { title: " " },
        { reason: 3 },
        { place: "" },
        { timeZone: " " },
        { extra: 1 },
        { modality: "CUSTOM" },
        { customModalityId: other },
        { modality: "CUSTOM", customModalityId: "bad" },
        { modality: "IN_PERSON" },
        { address: " " },
        { priority: "bad" },
        { visibility: "bad" },
        { modality: "unknown" },
        { meetingLink: " " },
        { phoneNumber: "1234" },
        { startsAt: "bad" },
        { startsAt: "2030-20-20T00:00:00Z" },
        { endsAt: payload.startsAt },
        { endsAt: "bad" },
      ].map((p) => ({ payload: { ...payload, ...p } })),
    );
  }
  test(
    "Invalid",
    invalid.map((patch) => ({ patch })),
  );
  if (row.action === "delete") {
    test("Outdated");
    test("Confirmed");
    test("Blocked");
    continue;
  }
  if (row.action === "prepareApproval") {
    test("Blocked");
    continue;
  }
  test("Done");
  test("Expired");
  test("Halted");
  test(
    "Rejected",
    [
      400,
      403,
      404,
      { status: "rejected" },
      { status: "conflict", code: "IDEMPOTENCY_CONFLICT" },
    ].map((value) => ({ value })),
  );
  test(
    "Replayed",
    index !== 0
      ? [{ value: { results: [{ opId: requestKey, status: "applied" }] } }]
      : [
          { variant: "error" },
          { variant: "null" },
          { variant: "503" },
          ...[
            null,
            {},
            { results: [] },
            { results: [null] },
            { results: [{ opId: other }] },
            { results: [{ opId: requestKey, status: "pending" }] },
            { results: [{ opId: requestKey, status: "applied" }] },
          ].map((value) => ({ value })),
        ],
  );
  const stages =
    row.action === "create"
      ? ["session", "calendar"]
      : [
          "session",
          "detail",
          ...(["delegatedChange", "createComment", "editComment"].includes(
            row.action,
          )
            ? ["link"]
            : []),
          ...(["createComment", "editComment"].includes(row.action)
            ? ["comment"]
            : []),
          ...(["acknowledge", "completeAssignment"].includes(row.action)
            ? ["assignment"]
            : []),
        ];
  for (const stage of stages) {
    const bad: unknown[] = ["offline", "throw", 503, {}];
    if (stage === "session") bad.push({ currentSessionId: "bad" });
    if (stage === "calendar") bad.push({ calendarId: other });
    if (stage === "detail")
      bad.push(
        { id: other, version: 2 },
        { id: appointmentId, version: 0.5 },
        ...(row.ownerId !== actorId
          ? [{ id: appointmentId, version: 2, ownerId: actorId }]
          : []),
      );
    if (["link", "assignment", "comment"].includes(stage)) {
      bad.push({ items: [], nextCursor: "bad", revision: 2 });
      if (stage !== "comment" || row.action === "editComment")
        bad.push(
          { items: [], nextCursor: null, revision: 2 },
          { items: [], nextCursor: cursor, revision: 2 },
        );
      if (stage === "assignment")
        bad.push(
          ...[
            { assigneeId: other },
            { acknowledgment: "bad" },
            { completedAt: 2 },
            row.action === "acknowledge"
              ? { completedAt: "done" }
              : { acknowledgment: "pending" },
          ].map((x) => ({
            items: [
              {
                id: reference,
                assigneeId: actorId,
                acknowledgment: "acknowledged",
                completedAt: null,
                ...x,
              },
            ],
            nextCursor: null,
            revision: 2,
          })),
        );
      if (stage === "comment" && row.action === "editComment")
        bad.push({
          items: [{ id: reference, authorId: other, version: 1 }],
          nextCursor: null,
        });
    }
    for (const [i, value] of bad.entries())
      it(row.action + " blocked " + stage + " " + i, () =>
        replay("Blocked", row, { stage, value }),
      );
    it(row.action + " purge " + stage, () =>
      replay("Purged", row, { stage, value: 401 }),
    );
  }
  if (index === 0) continue;
  test("Removed");
  test("Prepared");
  test(
    "Unresolved",
    [
      { requestKey },
      { state: "applied" },
      { appointmentId: other },
      { baseVersion: 2 },
      { sessionId: other },
      { supersedes: id },
    ].map((patch) => ({ patch })),
  );
  test(
    "Lost",
    stages.flatMap((stage) =>
      [
        "offline",
        403,
        {},
        ...(stage === "comment" && row.action === "createComment"
          ? []
          : [{ items: [], nextCursor: cursor, revision: 3 }]),
      ].map((value) => ({ stage, value })),
    ),
  );
}
