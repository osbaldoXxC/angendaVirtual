import type { createMobileSession } from "../session/mobile-session";
import type { createOfflineGate } from "./offline-gate";
import type { openSqlCipherCandidate } from "./sqlcipher-candidate";

type Store = Awaited<ReturnType<typeof openSqlCipherCandidate>>;
type Gate = ReturnType<typeof createOfflineGate>;
type Session = ReturnType<typeof createMobileSession>;
type State =
  | "queued"
  | "sending"
  | "uncertain"
  | "conflict"
  | "rejected"
  | "applied"
  | "submitted"
  | "resolved";
type TimedPayload = {
  title: string;
  reason: string;
  place: string;
  address?: string;
  modality: "IN_PERSON" | "VIRTUAL" | "PHONE" | "CUSTOM";
  customModalityId?: string;
  meetingLink?: string | null;
  phoneNumber?: string | null;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  visibility: "PRIVATE" | "SHARED";
  timeZone: string;
  startsAt: string;
  endsAt?: string;
};
type Shared = {
  format: 1;
  actorId: string;
  ownerId: string;
  sessionId: string;
  requestKey: string;
  state: State;
  supersedes?: string;
  resolution?: { choice: "keepServer" | "reprepare"; successorId?: string };
};
export type QueuedOwnedAction = Shared &
  (
    | {
        action: "cancel" | "delete";
        appointmentId: string;
        baseVersion: number;
      }
    | {
        action: "edit";
        appointmentId: string;
        baseVersion: number;
        payload: TimedPayload;
      }
    | {
        action: "create";
        calendarId: string;
        payload: TimedPayload;
        resultId?: string;
      }
    | {
        action: "acknowledge" | "completeAssignment";
        appointmentId: string;
        assignmentId: string;
        baseVersion: number;
      }
    | {
        action: "createComment";
        appointmentId: string;
        baseVersion: number;
        text: string;
        resultId?: string;
      }
    | {
        action: "editComment";
        appointmentId: string;
        baseVersion: number;
        commentId: string;
        commentVersion: number;
        text: string;
      }
    | {
        action: "delegatedChange";
        appointmentId: string;
        baseVersion: number;
        patch: { title?: string; reason?: string; place?: string };
        resultId?: string;
      }
  );
type Codec = {
  encode(value: string): Uint8Array;
  decode(value: Uint8Array): string;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const itemId = /^[a-f0-9]{32}$/;
const states: readonly State[] = [
  "queued",
  "sending",
  "uncertain",
  "conflict",
  "rejected",
  "applied",
  "submitted",
  "resolved",
];
function validPayload(value: unknown): value is TimedPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as TimedPayload;
  const allowed = [
    "title",
    "reason",
    "place",
    "address",
    "modality",
    "customModalityId",
    "meetingLink",
    "phoneNumber",
    "priority",
    "visibility",
    "timeZone",
    "startsAt",
    "endsAt",
  ];
  const text = (x: unknown) =>
    typeof x === "string" && x.trim().length > 0 && x.trim().length <= 4096;
  const instant = (x: unknown) =>
    typeof x === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      x,
    ) &&
    Number.isFinite(Date.parse(x));
  return (
    Object.keys(row).every((k) => allowed.includes(k)) &&
    text(row.title) &&
    text(row.reason) &&
    text(row.place) &&
    text(row.timeZone) &&
    (row.address === undefined || text(row.address)) &&
    (row.modality !== "IN_PERSON" || !!row.address) &&
    ["IN_PERSON", "VIRTUAL", "PHONE", "CUSTOM"].includes(row.modality) &&
    (row.modality === "CUSTOM"
      ? typeof row.customModalityId === "string" &&
        uuid.test(row.customModalityId)
      : row.customModalityId === undefined) &&
    (row.meetingLink === undefined ||
      row.meetingLink === null ||
      (row.modality === "VIRTUAL" && text(row.meetingLink))) &&
    (row.phoneNumber === undefined ||
      row.phoneNumber === null ||
      (row.modality === "PHONE" && text(row.phoneNumber))) &&
    ["LOW", "NORMAL", "HIGH", "URGENT"].includes(row.priority) &&
    ["PRIVATE", "SHARED"].includes(row.visibility) &&
    instant(row.startsAt) &&
    (row.endsAt === undefined ||
      (instant(row.endsAt) &&
        Date.parse(row.endsAt) > Date.parse(row.startsAt)))
  );
}
function valid(value: unknown): value is QueuedOwnedAction {
  if (!value || typeof value !== "object") return false;
  const row = value as QueuedOwnedAction;
  const common = [
    "action",
    "actorId",
    "format",
    "ownerId",
    "requestKey",
    "sessionId",
    "state",
    "supersedes",
    "resolution",
  ];
  if (
    row.format !== 1 ||
    ![row.actorId, row.ownerId, row.sessionId, row.requestKey].every(
      (x) => typeof x === "string" && uuid.test(x),
    ) ||
    !states.includes(row.state)
  )
    return false;
  if (
    row.supersedes !== undefined &&
    (typeof row.supersedes !== "string" || !itemId.test(row.supersedes))
  )
    return false;
  if (row.state === "resolved") {
    if (
      !row.resolution ||
      Object.keys(row.resolution).some(
        (k) => k !== "choice" && k !== "successorId",
      ) ||
      (row.resolution.choice !== "keepServer" &&
        row.resolution.choice !== "reprepare") ||
      (row.resolution.choice === "keepServer"
        ? row.resolution.successorId !== undefined
        : typeof row.resolution.successorId !== "string" ||
          !itemId.test(row.resolution.successorId))
    )
      return false;
  } else if (row.resolution !== undefined) return false;
  if (row.action === "delegatedChange") {
    if (
      !Object.keys(row).every((k) =>
        [
          ...common,
          "appointmentId",
          "baseVersion",
          "patch",
          "resultId",
        ].includes(k),
      ) ||
      row.actorId.toLowerCase() === row.ownerId.toLowerCase() ||
      typeof row.appointmentId !== "string" ||
      !uuid.test(row.appointmentId) ||
      !Number.isInteger(row.baseVersion) ||
      row.baseVersion < 1 ||
      row.baseVersion >= 2147483647 ||
      !row.patch ||
      typeof row.patch !== "object" ||
      Array.isArray(row.patch)
    )
      return false;
    const entries = Object.entries(row.patch);
    return (
      entries.length > 0 &&
      entries.every(
        ([key, value]) =>
          ["title", "reason", "place"].includes(key) &&
          typeof value === "string" &&
          value.trim().length > 0 &&
          value.trim().length <= 4096,
      ) &&
      row.state !== "applied" &&
      (row.resultId === undefined
        ? row.state !== "submitted"
        : row.state === "submitted" && uuid.test(row.resultId))
    );
  }
  if (row.state === "submitted") return false;
  if (row.action === "acknowledge" || row.action === "completeAssignment")
    return (
      Object.keys(row).every((k) =>
        [...common, "appointmentId", "assignmentId", "baseVersion"].includes(k),
      ) &&
      typeof row.appointmentId === "string" &&
      uuid.test(row.appointmentId) &&
      typeof row.assignmentId === "string" &&
      uuid.test(row.assignmentId) &&
      Number.isInteger(row.baseVersion) &&
      row.baseVersion > 0 &&
      row.baseVersion < 2147483647
    );
  if (row.action === "createComment" || row.action === "editComment") {
    const allowed = [
      ...common,
      "appointmentId",
      "baseVersion",
      "text",
      ...(row.action === "editComment"
        ? ["commentId", "commentVersion"]
        : ["resultId"]),
    ];
    if (
      !Object.keys(row).every((k) => allowed.includes(k)) ||
      typeof row.appointmentId !== "string" ||
      !uuid.test(row.appointmentId) ||
      !Number.isInteger(row.baseVersion) ||
      row.baseVersion < 1 ||
      row.baseVersion >= 2147483647 ||
      typeof row.text !== "string" ||
      !row.text.trim() ||
      row.text.length > 4096
    )
      return false;
    return row.action === "createComment"
      ? row.resultId === undefined
        ? row.state !== "applied"
        : row.state === "applied" && uuid.test(row.resultId)
      : typeof row.commentId === "string" &&
          uuid.test(row.commentId) &&
          Number.isInteger(row.commentVersion) &&
          row.commentVersion > 0 &&
          row.commentVersion < 2147483647;
  }
  if (row.actorId.toLowerCase() !== row.ownerId.toLowerCase()) return false;
  if (row.action === "create")
    return (
      Object.keys(row).every((k) =>
        [...common, "calendarId", "payload", "resultId"].includes(k),
      ) &&
      typeof row.calendarId === "string" &&
      uuid.test(row.calendarId) &&
      validPayload(row.payload) &&
      (row.resultId === undefined
        ? row.state !== "applied"
        : row.state === "applied" && uuid.test(row.resultId))
    );
  if (
    row.action !== "edit" &&
    row.action !== "cancel" &&
    row.action !== "delete"
  )
    return false;
  return (
    Object.keys(row).every((k) =>
      [
        ...common,
        "appointmentId",
        "baseVersion",
        ...(row.action === "edit" ? ["payload"] : []),
      ].includes(k),
    ) &&
    typeof row.appointmentId === "string" &&
    uuid.test(row.appointmentId) &&
    Number.isInteger(row.baseVersion) &&
    row.baseVersion > 0 &&
    row.baseVersion < 2147483647 &&
    (row.action !== "edit" || validPayload(row.payload))
  );
}

/**
 * Candidate only: callers must supply an unlocked gate with trusted lease and
 * durable purge, a SQLCipher store for exactly this account/owner and a live
 * session. Owner TIMED mutations, own comments and own assignment actions have concrete transports here.
 * Shared changes, approval and other actions remain blocked until their own
 * authorization and mutation contracts are explicitly integrated.
 */
export function createOfflineSyncCoordinator(input: {
  gate: Gate;
  store: Store;
  session: Session;
  actorId: string;
  ownerId: string;
  sessionId: string;
  codec: Codec;
}) {
  const { gate, store, session, codec } = input;
  if (
    ![input.actorId, input.ownerId, input.sessionId].every((x) =>
      uuid.test(x),
    ) ||
    store.scope.accountId !== input.actorId.toLowerCase() ||
    store.scope.ownerId !== input.ownerId.toLowerCase()
  )
    throw new TypeError("Account and owner scope required");
  let serial = Promise.resolve();
  let stopped = false;
  function enqueueWork<T>(work: () => Promise<T>): Promise<T> {
    const result = serial.then(work, work);
    serial = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  function inScope(row: QueuedOwnedAction) {
    return (
      row.actorId.toLowerCase() === input.actorId.toLowerCase() &&
      row.ownerId.toLowerCase() === input.ownerId.toLowerCase() &&
      row.sessionId.toLowerCase() === input.sessionId.toLowerCase()
    );
  }
  async function read(id: string): Promise<QueuedOwnedAction | null> {
    if (!itemId.test(id) || stopped) return null;
    const bytes = await gate.read(async () => {
      const value = await store.read("queue", id);
      if (!value) throw new Error("Queue item missing");
      return value;
    });
    if (!bytes) return null;
    try {
      const row: unknown = JSON.parse(codec.decode(bytes));
      return valid(row) && inScope(row) ? row : null;
    } finally {
      bytes.fill(0);
    }
  }
  async function write(id: string, row: QueuedOwnedAction): Promise<boolean> {
    if (stopped || !itemId.test(id) || !valid(row) || !inScope(row))
      return false;
    const bytes = codec.encode(JSON.stringify(row));
    try {
      return await gate.write(() => store.write("queue", id, bytes));
    } finally {
      bytes.fill(0);
    }
  }
  /** Revalidate without sending any mutation; incomplete pagination fails closed. */
  async function currentVersions(row: QueuedOwnedAction): Promise<{
    version: number | null;
    commentVersion?: number;
    appointment?: Record<string, unknown>;
    comment?: { id: string; text: string; version: number };
  } | null> {
    const currentSession = await session.read("/api/v1/auth/sessions");
    if (!currentSession || !currentSession.ok) return null;
    const sessionData = await currentSession.json();
    if (
      typeof sessionData.currentSessionId !== "string" ||
      sessionData.currentSessionId.toLowerCase() !== row.sessionId.toLowerCase()
    )
      return null;
    if (row.action === "create") {
      const response = await session.read("/api/v1/appointments/list", {
        limit: 1,
      });
      if (!response || !response.ok) return null;
      const data = await response.json();
      return typeof data.calendarId === "string" &&
        data.calendarId.toLowerCase() === row.calendarId.toLowerCase()
        ? { version: null }
        : null;
    }
    const delegated = row.actorId.toLowerCase() !== row.ownerId.toLowerCase();
    if (delegated) {
      let cursor: string | null = null;
      const seen = new Set<string>();
      let found = false;
      for (let page = 0; page < 100; page++) {
        const response = await session.read(
          cursor
            ? `/api/v1/assistant-links/page/${cursor}`
            : "/api/v1/assistant-links/",
        );
        if (!response || !response.ok) return null;
        const data = await response.json();
        if (
          !Array.isArray(data.items) ||
          !(
            data.nextCursor === null ||
            (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
          )
        )
          return null;
        if (
          data.items.some(
            (x: {
              ownerId?: unknown;
              assistantId?: unknown;
              role?: unknown;
              revision?: unknown;
            }) =>
              typeof x.ownerId === "string" &&
              x.ownerId.toLowerCase() === row.ownerId.toLowerCase() &&
              typeof x.assistantId === "string" &&
              x.assistantId.toLowerCase() === row.actorId.toLowerCase() &&
              x.role === "ASSISTANT" &&
              Number.isInteger(x.revision),
          )
        ) {
          found = true;
          break;
        }
        if (!data.nextCursor) break;
        if (seen.has(data.nextCursor)) return null;
        seen.add(data.nextCursor);
        cursor = data.nextCursor;
      }
      if (!found) return null;
    }
    const path = delegated
      ? `/api/v1/shared-agendas/${row.ownerId}/appointments/${row.appointmentId}`
      : `/api/v1/appointments/${row.appointmentId}`;
    const response = await session.read(path);
    if (!response || !response.ok) return null;
    const detail = await response.json();
    if (
      typeof detail.id !== "string" ||
      detail.id.toLowerCase() !== row.appointmentId.toLowerCase() ||
      !Number.isInteger(detail.version) ||
      detail.version < 1 ||
      (delegated &&
        (typeof detail.ownerId !== "string" ||
          detail.ownerId.toLowerCase() !== row.ownerId.toLowerCase()))
    )
      return null;
    const appointment = Object.fromEntries(
      [
        "id",
        "title",
        "reason",
        "place",
        "address",
        "modality",
        "customModalityId",
        "customModalityName",
        "meetingLink",
        "phoneNumber",
        "priority",
        "visibility",
        "timeZone",
        "startsAt",
        "endsAt",
        "cancelledAt",
        "completedAt",
        "version",
      ]
        .filter((key) => Object.prototype.hasOwnProperty.call(detail, key))
        .map((key) => [key, detail[key]]),
    );
    if (
      row.action === "acknowledge" ||
      row.action === "completeAssignment" ||
      row.action === "editComment" ||
      row.action === "createComment"
    ) {
      const assignment =
        row.action === "acknowledge" || row.action === "completeAssignment";
      let cursor: string | null = null;
      const seen = new Set<string>();
      let found = row.action === "createComment";
      let commentVersion: number | undefined;
      let comment: { id: string; text: string; version: number } | undefined;
      for (let page = 0; page < 100; page++) {
        const root = `/api/v1/appointments/${row.appointmentId}/${assignment ? "assignments" : "comments"}`;
        const pageResponse = await session.read(
          cursor ? `${root}/page/${cursor}` : root,
        );
        if (!pageResponse || !pageResponse.ok) return null;
        const data = await pageResponse.json();
        if (
          !Array.isArray(data.items) ||
          !(
            data.nextCursor === null ||
            (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
          ) ||
          (assignment && data.revision !== detail.version)
        )
          return null;
        if (row.action === "createComment") break;
        if (row.action === "editComment") {
          const item = data.items.find(
            (x: { id?: unknown }) =>
              typeof x.id === "string" &&
              x.id.toLowerCase() === row.commentId.toLowerCase(),
          );
          if (item) {
            if (
              typeof item.authorId !== "string" ||
              item.authorId.toLowerCase() !== row.actorId.toLowerCase() ||
              typeof item.text !== "string" ||
              !Number.isInteger(item.version) ||
              item.version < 1
            )
              return null;
            commentVersion = item.version;
            comment = { id: item.id, text: item.text, version: item.version };
            found = true;
            break;
          }
        } else if (
          row.action === "acknowledge" ||
          row.action === "completeAssignment"
        ) {
          const item = data.items.find(
            (x: { id?: unknown }) =>
              typeof x.id === "string" &&
              x.id.toLowerCase() === row.assignmentId.toLowerCase(),
          );
          if (item) {
            if (
              typeof item.assigneeId !== "string" ||
              item.assigneeId.toLowerCase() !== row.actorId.toLowerCase()
            )
              return null;
            found = true;
            break;
          }
        }
        if (!data.nextCursor) break;
        if (seen.has(data.nextCursor)) return null;
        seen.add(data.nextCursor);
        cursor = data.nextCursor;
      }
      if (!found) return null;
      return {
        version: detail.version,
        appointment,
        ...(commentVersion === undefined ? {} : { commentVersion }),
        ...(comment ? { comment } : {}),
      };
    }
    return { version: detail.version, appointment };
  }
  type Resolution =
    | { kind: "keepServer"; confirmed: true }
    | {
        kind: "reprepare";
        confirmed: true;
        successorId: string;
        successor: QueuedOwnedAction;
      };
  async function resolveConflict(
    id: string,
    choice: Resolution,
  ): Promise<"resolved" | "blocked"> {
    if (
      stopped ||
      !itemId.test(id) ||
      !choice ||
      choice.confirmed !== true ||
      (choice.kind !== "keepServer" && choice.kind !== "reprepare")
    )
      return "blocked";
    const raw = await gate.read(async () => {
      const bytes = await store.read("queue", id);
      if (!bytes) throw new Error("Queue item missing");
      return bytes;
    });
    if (!raw) return "blocked";
    try {
      const original: unknown = JSON.parse(codec.decode(raw));
      if (
        !valid(original) ||
        !inScope(original) ||
        original.state !== "conflict"
      )
        return "blocked";
      const current = await currentVersions(original);
      if (!current || stopped || gate.getState() !== "open") return "blocked";
      if (choice.kind === "keepServer") {
        const resolved: QueuedOwnedAction = {
          ...original,
          state: "resolved",
          resolution: { choice: "keepServer" },
        };
        const bytes = codec.encode(JSON.stringify(resolved));
        try {
          return (await gate.write(() =>
            store.replaceIfUnchanged(id, raw, bytes),
          ))
            ? "resolved"
            : "blocked";
        } finally {
          bytes.fill(0);
        }
      }
      const next = choice.successor;
      if (
        !itemId.test(choice.successorId) ||
        choice.successorId === id ||
        !valid(next) ||
        !inScope(next) ||
        next.state !== "queued" ||
        next.resolution !== undefined ||
        next.supersedes !== undefined ||
        next.action !== original.action ||
        next.requestKey.toLowerCase() === original.requestKey.toLowerCase()
      )
        return "blocked";
      if (original.action === "create") {
        if (
          next.action !== "create" ||
          next.calendarId.toLowerCase() !== original.calendarId.toLowerCase()
        )
          return "blocked";
      } else {
        if (
          next.action === "create" ||
          next.appointmentId.toLowerCase() !==
            original.appointmentId.toLowerCase() ||
          next.baseVersion !== current.version
        )
          return "blocked";
        if (
          next.action === "edit" &&
          next.payload.visibility !== current.appointment?.visibility
        )
          return "blocked";
        if (
          original.action === "editComment" &&
          (next.action !== "editComment" ||
            next.commentId.toLowerCase() !== original.commentId.toLowerCase() ||
            next.commentVersion !== current.commentVersion)
        )
          return "blocked";
        if (
          (original.action === "acknowledge" ||
            original.action === "completeAssignment") &&
          (next.action !== original.action ||
            next.assignmentId.toLowerCase() !==
              original.assignmentId.toLowerCase())
        )
          return "blocked";
      }
      const resolved: QueuedOwnedAction = {
        ...original,
        state: "resolved",
        resolution: { choice: "reprepare", successorId: choice.successorId },
      };
      const successor: QueuedOwnedAction = { ...next, supersedes: id };
      const resolvedBytes = codec.encode(JSON.stringify(resolved));
      const successorBytes = codec.encode(JSON.stringify(successor));
      try {
        return (await gate.write(() =>
          store.replaceAndInsert(
            id,
            raw,
            resolvedBytes,
            choice.successorId,
            successorBytes,
          ),
        ))
          ? "resolved"
          : "blocked";
      } finally {
        resolvedBytes.fill(0);
        successorBytes.fill(0);
      }
    } catch {
      return "blocked";
    } finally {
      raw.fill(0);
    }
  }
  async function sync(id: string): Promise<State | "blocked"> {
    const row = await read(id);
    if (!row) return "blocked";
    if (row.state === "sending") {
      return (await write(id, { ...row, state: "uncertain" }))
        ? "uncertain"
        : "blocked";
    }
    if (row.state !== "queued") return row.state;
    try {
      const sessionResponse = await session.read("/api/v1/auth/sessions");
      if (!sessionResponse) return "blocked";
      if (sessionResponse.status === 401) {
        await gate.purgeScope();
        return "blocked";
      }
      if (!sessionResponse.ok) return "blocked";
      const sessionData = await sessionResponse.json();
      if (
        typeof sessionData.currentSessionId !== "string" ||
        !uuid.test(sessionData.currentSessionId)
      )
        return "blocked";
      if (
        sessionData.currentSessionId.toLowerCase() !==
        row.sessionId.toLowerCase()
      ) {
        await gate.purgeScope();
        return "blocked";
      }
      if (row.action === "create") {
        const list = await session.read("/api/v1/appointments/list", {
          limit: 1,
        });
        if (!list) return "blocked";
        if (list.status === 401) {
          await gate.purgeScope();
          return "blocked";
        }
        if (!list.ok) return "blocked";
        const data = await list.json();
        if (
          typeof data.calendarId !== "string" ||
          data.calendarId.toLowerCase() !== row.calendarId.toLowerCase()
        )
          return "blocked";
      } else {
        const assignmentAction =
          row.action === "acknowledge" || row.action === "completeAssignment";
        const commentAction =
          row.action === "createComment" || row.action === "editComment";
        const changeRequest = row.action === "delegatedChange";
        const delegated =
          row.actorId.toLowerCase() !== row.ownerId.toLowerCase();
        if (delegated && !assignmentAction && !commentAction && !changeRequest)
          return "blocked";
        if (delegated && (commentAction || changeRequest)) {
          let cursor: string | null = null;
          let found = false;
          const visited = new Set<string>();
          for (let page = 0; page < 100; page++) {
            const response = await session.read(
              cursor
                ? `/api/v1/assistant-links/page/${cursor}`
                : "/api/v1/assistant-links/",
            );
            if (!response) return "blocked";
            if (response.status === 401) {
              await gate.purgeScope();
              return "blocked";
            }
            if (!response.ok) return "blocked";
            const data = await response.json();
            if (
              !Array.isArray(data.items) ||
              !(
                data.nextCursor === null ||
                (typeof data.nextCursor === "string" &&
                  uuid.test(data.nextCursor))
              )
            )
              return "blocked";
            if (
              data.items.some(
                (x: {
                  ownerId?: unknown;
                  assistantId?: unknown;
                  role?: unknown;
                  revision?: unknown;
                }) =>
                  typeof x.ownerId === "string" &&
                  x.ownerId.toLowerCase() === row.ownerId.toLowerCase() &&
                  typeof x.assistantId === "string" &&
                  x.assistantId.toLowerCase() === row.actorId.toLowerCase() &&
                  x.role === "ASSISTANT" &&
                  Number.isInteger(x.revision),
              )
            ) {
              found = true;
              break;
            }
            if (!data.nextCursor) break;
            if (visited.has(data.nextCursor)) return "blocked";
            visited.add(data.nextCursor);
            cursor = data.nextCursor;
          }
          if (!found) return "blocked";
        }
        const detailPath = !delegated
          ? `/api/v1/appointments/${row.appointmentId}`
          : assignmentAction
            ? `/api/v1/assigned-appointments/owner/${row.ownerId}/appointment/${row.appointmentId}`
            : `/api/v1/shared-agendas/${row.ownerId}/appointments/${row.appointmentId}`;
        const detailResponse = await session.read(detailPath);
        if (!detailResponse) return "blocked";
        if (detailResponse.status === 401) {
          await gate.purgeScope();
          return "blocked";
        }
        if (detailResponse.status === 403 || detailResponse.status === 404) {
          return (await write(id, { ...row, state: "rejected" }))
            ? "rejected"
            : "blocked";
        }
        if (!detailResponse.ok) return "blocked";
        const detail = await detailResponse.json();
        if (
          typeof detail.id !== "string" ||
          detail.id.toLowerCase() !== row.appointmentId.toLowerCase() ||
          !Number.isInteger(detail.version)
        )
          return "blocked";
        if (
          delegated &&
          (typeof detail.ownerId !== "string" ||
            detail.ownerId.toLowerCase() !== row.ownerId.toLowerCase())
        )
          return "blocked";
        if (
          delegated &&
          (row.action === "acknowledge" ||
            row.action === "completeAssignment") &&
          (typeof detail.assignmentId !== "string" ||
            detail.assignmentId.toLowerCase() !==
              row.assignmentId.toLowerCase())
        )
          return "blocked";
        if (
          detail.version !== row.baseVersion ||
          (row.action === "edit" &&
            detail.visibility !== row.payload.visibility)
        ) {
          return (await write(id, { ...row, state: "conflict" }))
            ? "conflict"
            : "blocked";
        }
        if (row.action === "createComment" || row.action === "editComment") {
          let cursor: string | null = null;
          let found = row.action === "createComment";
          const visited = new Set<string>();
          for (let page = 0; page < 100; page++) {
            const path = `/api/v1/appointments/${row.appointmentId}/comments${cursor ? `/page/${cursor}` : ""}`;
            const response = await session.read(path);
            if (!response) return "blocked";
            if (response.status === 401) {
              await gate.purgeScope();
              return "blocked";
            }
            if (response.status === 403 || response.status === 404)
              return (await write(id, { ...row, state: "rejected" }))
                ? "rejected"
                : "blocked";
            if (!response.ok) return "blocked";
            const data = await response.json();
            if (
              !Array.isArray(data.items) ||
              !(
                data.nextCursor === null ||
                (typeof data.nextCursor === "string" &&
                  uuid.test(data.nextCursor))
              )
            )
              return "blocked";
            if (row.action === "createComment") break;
            const match = data.items.find(
              (x: { id?: unknown }) =>
                typeof x.id === "string" &&
                x.id.toLowerCase() === row.commentId.toLowerCase(),
            );
            if (match) {
              if (
                typeof match.authorId !== "string" ||
                match.authorId.toLowerCase() !== row.actorId.toLowerCase() ||
                !Number.isInteger(match.version)
              )
                return "blocked";
              if (match.version !== row.commentVersion)
                return (await write(id, { ...row, state: "conflict" }))
                  ? "conflict"
                  : "blocked";
              found = true;
              break;
            }
            if (!data.nextCursor) break;
            if (visited.has(data.nextCursor)) return "blocked";
            visited.add(data.nextCursor);
            cursor = data.nextCursor;
          }
          if (!found) return "blocked";
        }
        if (
          row.action === "acknowledge" ||
          row.action === "completeAssignment"
        ) {
          let cursor: string | null = null;
          let found = false;
          const visited = new Set<string>();
          for (let page = 0; page < 100; page++) {
            const path = `/api/v1/appointments/${row.appointmentId}/assignments${cursor ? `/page/${cursor}` : ""}`;
            const response = await session.read(path);
            if (!response) return "blocked";
            if (response.status === 401) {
              await gate.purgeScope();
              return "blocked";
            }
            if (response.status === 403 || response.status === 404)
              return (await write(id, { ...row, state: "rejected" }))
                ? "rejected"
                : "blocked";
            if (!response.ok) return "blocked";
            const data = await response.json();
            if (
              !Number.isInteger(data.revision) ||
              !Array.isArray(data.items) ||
              !(
                data.nextCursor === null ||
                (typeof data.nextCursor === "string" &&
                  uuid.test(data.nextCursor))
              )
            )
              return "blocked";
            if (data.revision !== row.baseVersion)
              return (await write(id, { ...row, state: "conflict" }))
                ? "conflict"
                : "blocked";
            const match = data.items.find(
              (x: { id?: unknown }) =>
                typeof x.id === "string" &&
                x.id.toLowerCase() === row.assignmentId.toLowerCase(),
            );
            if (match) {
              if (
                typeof match.assigneeId !== "string" ||
                match.assigneeId.toLowerCase() !== row.actorId.toLowerCase() ||
                !["pending", "acknowledged"].includes(match.acknowledgment) ||
                !(
                  match.completedAt === null ||
                  typeof match.completedAt === "string"
                )
              )
                return "blocked";
              if (
                row.action === "completeAssignment" &&
                match.acknowledgment !== "acknowledged"
              )
                return "blocked";
              if (row.action === "acknowledge" && match.completedAt !== null)
                return "blocked";
              found = true;
              break;
            }
            if (!data.nextCursor) break;
            if (visited.has(data.nextCursor)) return "blocked";
            visited.add(data.nextCursor);
            cursor = data.nextCursor;
          }
          if (!found) return "blocked";
        }
      }
      if (
        stopped ||
        gate.getState() !== "open" ||
        !(await write(id, { ...row, state: "sending" }))
      )
        return "blocked";
      if (stopped || gate.getState() !== "open") return "uncertain";
      const path =
        row.action === "create"
          ? "/api/v1/appointments/"
          : row.action === "delegatedChange"
            ? "/api/v1/change-requests/"
            : row.action === "acknowledge" ||
                row.action === "completeAssignment"
              ? `/api/v1/assignments/${row.assignmentId}/${row.action === "acknowledge" ? "acknowledge" : "complete"}`
              : row.action === "createComment"
                ? `/api/v1/appointments/${row.appointmentId}/comments`
                : row.action === "editComment"
                  ? `/api/v1/appointments/${row.appointmentId}/comments/${row.commentId}/edit`
                  : `/api/v1/appointments/${row.appointmentId}/${row.action}`;
      // Assignment endpoints are idempotent by assignment and revision, and do not accept requestKey.
      const body =
        row.action === "create"
          ? {
              requestKey: row.requestKey,
              calendarId: row.calendarId,
              ...row.payload,
            }
          : row.action === "delegatedChange"
            ? {
                appointmentId: row.appointmentId,
                requestKey: row.requestKey,
                baseVersion: row.baseVersion,
                patch: row.patch,
              }
            : row.action === "edit"
              ? {
                  requestKey: row.requestKey,
                  baseVersion: row.baseVersion,
                  ...row.payload,
                }
              : row.action === "acknowledge"
                ? { revision: row.baseVersion }
                : row.action === "completeAssignment"
                  ? { revision: row.baseVersion, confirmed: true }
                  : row.action === "createComment"
                    ? {
                        requestKey: row.requestKey,
                        appointmentVersion: row.baseVersion,
                        text: row.text,
                      }
                    : row.action === "editComment"
                      ? {
                          requestKey: row.requestKey,
                          appointmentVersion: row.baseVersion,
                          commentVersion: row.commentVersion,
                          text: row.text,
                        }
                      : {
                          requestKey: row.requestKey,
                          baseVersion: row.baseVersion,
                          confirmed: true,
                        };
      const response = await session.write(path, body);
      let state: State = "uncertain";
      let resultId: string | undefined;
      if (
        response &&
        (response.status === 200 ||
          ((row.action === "create" ||
            row.action === "createComment" ||
            row.action === "delegatedChange") &&
            response.status === 201))
      ) {
        const result = await response.json();
        if (row.action === "delegatedChange") {
          if (
            typeof result.id === "string" &&
            uuid.test(result.id) &&
            typeof result.expiresAt === "string" &&
            Number.isFinite(Date.parse(result.expiresAt))
          ) {
            resultId = result.id;
            state = "submitted";
          }
        } else if (row.action === "create") {
          if (typeof result.id === "string" && uuid.test(result.id)) {
            resultId = result.id;
            state = "applied";
          }
        } else if (row.action === "createComment") {
          if (
            typeof result.id === "string" &&
            uuid.test(result.id) &&
            result.version === 1
          ) {
            resultId = result.id;
            state = "applied";
          }
        } else if (row.action === "editComment") {
          if (
            typeof result.id === "string" &&
            result.id.toLowerCase() === row.commentId.toLowerCase() &&
            result.version === row.commentVersion + 1
          )
            state = "applied";
        } else if (row.action === "acknowledge") {
          if (
            result.revision === row.baseVersion &&
            typeof result.acknowledgedAt === "string" &&
            Number.isFinite(Date.parse(result.acknowledgedAt))
          )
            state = "applied";
        } else if (row.action === "completeAssignment") {
          if (
            result.revision === row.baseVersion &&
            typeof result.completedAt === "string" &&
            Number.isFinite(Date.parse(result.completedAt)) &&
            typeof result.appointmentCompleted === "boolean"
          )
            state = "applied";
        } else if (
          Number.isInteger(result.version) &&
          result.version === row.baseVersion + 1
        )
          state = "applied";
      } else if (response?.status === 409 || response?.status === 412)
        state = "conflict";
      else if (response && [400, 403, 404].includes(response.status))
        state = "rejected";
      else if (response?.status === 401) {
        await gate.purgeScope();
        return "blocked";
      }
      const updated: QueuedOwnedAction =
        (row.action === "create" || row.action === "createComment") &&
        state === "applied" &&
        resultId
          ? { ...row, state, resultId }
          : row.action === "delegatedChange" &&
              state === "submitted" &&
              resultId
            ? { ...row, state, resultId }
            : { ...row, state };
      if (!(await write(id, updated))) return "uncertain";
      return state;
    } catch {
      const latest = await read(id).catch(() => null);
      if (latest?.state === "sending") {
        return (await write(id, { ...latest, state: "uncertain" }))
          ? "uncertain"
          : "blocked";
      }
      return "blocked";
    }
  }
  return {
    /** Stop synchronously on background or context change; caller locks/purges the gate. */
    stop() {
      stopped = true;
    },
    list(): Promise<string[]> {
      return enqueueWork(async () => {
        let ids: string[] = [];
        const marker = await gate.read(async () => {
          ids = await store.list("queue");
          return new Uint8Array([1]);
        });
        if (!marker || stopped) return [];
        marker.fill(0);
        return ids;
      });
    },
    get(id: string) {
      return enqueueWork(() => read(id));
    },
    /** Explicitly prepared action, not server approval; never creates a request key. */
    put(id: string, row: QueuedOwnedAction) {
      return enqueueWork(async () => {
        if (
          !valid(row) ||
          row.state !== "queued" ||
          row.supersedes !== undefined ||
          row.resolution !== undefined ||
          !inScope(row) ||
          !itemId.test(id)
        )
          return false;
        let occupied = true;
        const marker = await gate.read(async () => {
          const existing = await store.read("queue", id);
          occupied = existing !== null;
          existing?.fill(0);
          return new Uint8Array([1]);
        });
        if (!marker) return false;
        marker.fill(0);
        return !occupied && write(id, row);
      });
    },
    sync(id: string) {
      return enqueueWork(() => sync(id));
    },
    /** Fresh, authorized server data for a person to review; never a cached snapshot. */
    inspectConflict(id: string) {
      return enqueueWork(async () => {
        try {
          const row = await read(id);
          if (!row || row.state !== "conflict") return null;
          const current = await currentVersions(row);
          if (!current || stopped || gate.getState() !== "open") return null;
          const latest = await read(id);
          return latest?.state === "conflict" &&
            latest.requestKey === row.requestKey
            ? current
            : null;
        } catch {
          return null;
        }
      });
    },
    /** Only confirmed choices are recorded; a new operation is prepared, never sent here. */
    resolveConflict(id: string, choice: Resolution) {
      return enqueueWork(() => resolveConflict(id, choice));
    },
    /** Conflict, uncertain and linked resolution history cannot be discarded here. */
    discard(id: string) {
      return enqueueWork(async () => {
        const row = await read(id);
        if (
          !row ||
          row.state === "sending" ||
          row.state === "uncertain" ||
          row.state === "conflict" ||
          row.state === "resolved" ||
          row.supersedes
        )
          return false;
        return gate.write(() => store.remove("queue", id));
      });
    },
  };
}
