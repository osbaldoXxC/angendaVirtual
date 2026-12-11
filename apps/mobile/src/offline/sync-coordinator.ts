import type { createMobileSession } from "../session/mobile-session";
import type { createOfflineGate } from "./offline-gate";
import type { openSqlCipherCandidate } from "./sqlcipher-candidate";

type Store = Awaited<ReturnType<typeof openSqlCipherCandidate>>;
type Gate = ReturnType<typeof createOfflineGate>;
type Session = ReturnType<typeof createMobileSession>;
type State = "queued" | "sending" | "uncertain" | "conflict" | "rejected" | "applied";
export type QueuedOwnedAction = {
  format: 1; actorId: string; ownerId: string; sessionId: string; appointmentId: string;
  action: "cancel" | "delete"; requestKey: string; baseVersion: number; state: State;
};
type Codec = { encode(value: string): Uint8Array; decode(value: Uint8Array): string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const itemId = /^[a-f0-9]{32}$/;
const states: readonly State[] = ["queued", "sending", "uncertain", "conflict", "rejected", "applied"];
function valid(value: unknown): value is QueuedOwnedAction {
  if (!value || typeof value !== "object") return false;
  const row = value as QueuedOwnedAction;
  return Object.keys(row).sort().join(",") === "action,actorId,appointmentId,baseVersion,format,ownerId,requestKey,sessionId,state" &&
    row.format === 1 && [row.actorId, row.ownerId, row.sessionId, row.appointmentId, row.requestKey].every(x => typeof x === "string" && uuid.test(x)) &&
    row.actorId.toLowerCase() === row.ownerId.toLowerCase() && (row.action === "cancel" || row.action === "delete") &&
    Number.isInteger(row.baseVersion) && row.baseVersion > 0 && row.baseVersion < 2147483647 && states.includes(row.state);
}

/**
 * Candidate only: callers must supply an unlocked gate with trusted lease and
 * durable purge, a SQLCipher store for exactly this account/owner and a live
 * session. Only owner cancellation/deletion have concrete transports here.
 * Shared changes, approval and other actions remain blocked until their own
 * authorization and mutation contracts are explicitly integrated.
 */
export function createOfflineSyncCoordinator(input: { gate: Gate; store: Store; session: Session; actorId: string; ownerId: string; sessionId: string; codec: Codec }) {
  const { gate, store, session, codec } = input;
  if (![input.actorId, input.ownerId, input.sessionId].every(x => uuid.test(x)) || input.actorId.toLowerCase() !== input.ownerId.toLowerCase() || store.scope.accountId !== input.actorId.toLowerCase() || store.scope.ownerId !== input.ownerId.toLowerCase()) throw new TypeError("Owner scope required");
  let serial = Promise.resolve(); let stopped = false;
  function enqueueWork<T>(work: () => Promise<T>): Promise<T> { const result = serial.then(work, work); serial = result.then(() => {}, () => {}); return result; }
  function inScope(row: QueuedOwnedAction) { return row.actorId.toLowerCase() === input.actorId.toLowerCase() && row.ownerId.toLowerCase() === input.ownerId.toLowerCase() && row.sessionId.toLowerCase() === input.sessionId.toLowerCase(); }
  async function read(id: string): Promise<QueuedOwnedAction | null> {
    if (!itemId.test(id) || stopped) return null;
    const bytes = await gate.read(async () => { const value = await store.read("queue", id); if (!value) throw new Error("Queue item missing"); return value; });
    if (!bytes) return null;
    try { const row: unknown = JSON.parse(codec.decode(bytes)); return valid(row) && inScope(row) ? row : null; } finally { bytes.fill(0); }
  }
  async function write(id: string, row: QueuedOwnedAction): Promise<boolean> {
    if (stopped || !itemId.test(id) || !valid(row) || !inScope(row)) return false;
    const bytes = codec.encode(JSON.stringify(row));
    try { return await gate.write(() => store.write("queue", id, bytes)); } finally { bytes.fill(0); }
  }
  async function sync(id: string): Promise<State | "blocked"> {
    const row = await read(id); if (!row) return "blocked";
    if (row.state === "sending") { return await write(id, { ...row, state: "uncertain" }) ? "uncertain" : "blocked"; }
    if (row.state !== "queued") return row.state;
    try {
      const sessionResponse = await session.read("/api/v1/auth/sessions");
      if (!sessionResponse) return "blocked";
      if (sessionResponse.status === 401) { await gate.purgeScope(); return "blocked"; }
      if (!sessionResponse.ok) return "blocked";
      const sessionData = await sessionResponse.json();
      if (sessionData.currentSessionId !== row.sessionId) { await gate.purgeScope(); return "blocked"; }
      const detailResponse = await session.read(`/api/v1/appointments/${row.appointmentId}`);
      if (!detailResponse) return "blocked";
      if (detailResponse.status === 401) { await gate.purgeScope(); return "blocked"; }
      if (detailResponse.status === 403 || detailResponse.status === 404) { return await write(id, { ...row, state: "rejected" }) ? "rejected" : "blocked"; }
      if (!detailResponse.ok) return "blocked";
      const detail = await detailResponse.json();
      if (typeof detail.id !== "string" || detail.id.toLowerCase() !== row.appointmentId.toLowerCase() || !Number.isInteger(detail.version)) return "blocked";
      if (detail.version !== row.baseVersion) { return await write(id, { ...row, state: "conflict" }) ? "conflict" : "blocked"; }
      if (stopped || gate.getState() !== "open" || !(await write(id, { ...row, state: "sending" }))) return "blocked";
      if (stopped || gate.getState() !== "open") return "uncertain";
      const response = await session.write(`/api/v1/appointments/${row.appointmentId}/${row.action}`, { requestKey: row.requestKey, baseVersion: row.baseVersion, confirmed: true });
      let state: State = "uncertain";
      if (response?.status === 200) { const result = await response.json(); if (Number.isInteger(result.version) && result.version === row.baseVersion + 1) state = "applied"; }
      else if (response?.status === 409 || response?.status === 412) state = "conflict";
      else if (response && [400, 403, 404].includes(response.status)) state = "rejected";
      else if (response?.status === 401) { await gate.purgeScope(); return "blocked"; }
      if (!(await write(id, { ...row, state }))) return "uncertain";
      return state;
    } catch {
      const latest = await read(id).catch(() => null);
      if (latest?.state === "sending") { return await write(id, { ...latest, state: "uncertain" }) ? "uncertain" : "blocked"; }
      return "blocked";
    }
  }
  return {
    /** Stop synchronously on background or context change; caller locks/purges the gate. */
    stop() { stopped = true; },
    list(): Promise<string[]> { return enqueueWork(async () => { let ids: string[] = []; const marker = await gate.read(async () => { ids = await store.list("queue"); return new Uint8Array([1]); }); if (!marker || stopped) return []; marker.fill(0); return ids; }); },
    get(id: string) { return enqueueWork(() => read(id)); },
    /** Explicitly prepared action, not server approval; never creates a request key. */
    put(id: string, row: QueuedOwnedAction) { return enqueueWork(async () => { if (!valid(row) || row.state !== "queued" || !inScope(row) || !itemId.test(id)) return false; let occupied = true; const marker = await gate.read(async () => { const existing = await store.read("queue", id); occupied = existing !== null; existing?.fill(0); return new Uint8Array([1]); }); if (!marker) return false; marker.fill(0); return !occupied && write(id, row); }); },
    sync(id: string) { return enqueueWork(() => sync(id)); },
    /** Explicit user disposal only; uncertain or in-flight requests cannot be discarded here. */
    discard(id: string) { return enqueueWork(async () => { const row = await read(id); if (!row || row.state === "sending" || row.state === "uncertain") return false; return gate.write(() => store.remove("queue", id)); }); },
  };
}
