import { expect, it, vi } from "vitest";
import { openSqlCipherCandidate } from "../src/offline/sqlcipher-candidate";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/sql.json";
const native = vi.hoisted(() => ({
  read: vi.fn(),
  open: vi.fn(),
  platform: { OS: "android" },
  app: { currentState: "active", addEventListener: vi.fn() },
}));
vi.mock("expo-sqlite", () => ({ openDatabaseAsync: native.open }));
vi.mock("expo-crypto", () => ({ randomUUID: vi.fn() }));
vi.mock("../src/offline/secure-key-store", () => ({
  readOfflineKey: native.read,
}));
vi.mock("../src/offline/purge-candidate", () => ({
  getAndroidOfflineDatabaseDirectory: async () => "/test",
}));
vi.mock("../src/offline/android-persistent-clock-candidate", () => ({}));
vi.mock("../src/offline/secure-purge-ledger-candidate", () => ({}));
vi.mock("react-native", () => ({
  Platform: native.platform,
  AppState: native.app,
}));
const handle = "a".repeat(32),
  id = "b".repeat(32),
  next = "c".repeat(32),
  accountId = "11111111-1111-4111-8111-111111111111",
  ownerId = "22222222-2222-4222-8222-222222222222";
const variants: Record<string, string[]> = {
  Denied: [
    "platform",
    "background",
    "handle",
    "owner",
    "account",
    "key",
    "missing",
    "cipher",
    "blank",
    "metadata",
    "scope",
    "accountMismatch",
    "late",
    "native",
  ],
  Invalid: [
    "id",
    "payload",
    "area",
    "list",
    "row",
    "expected",
    "equal",
    "empty",
  ],
  Conflict: ["remove", "replace"],
  Closed: ["snapshot", "queue"],
};
for (const [key, steps] of Object.entries(traces))
  for (const v of variants[key] ?? ["normal"])
    it(key + " " + v, async () => {
      let change!: (state: string) => void;
      native.app.currentState = v === "background" ? "background" : "active";
      native.platform.OS = v === "platform" ? "ios" : "android";
      native.app.addEventListener.mockImplementation((_, fn) => {
        change = fn;
        return { remove: vi.fn() };
      });
      const payload = new Uint8Array([1, 2]),
        successor = new Uint8Array([3]);
      const getFirstAsync = vi.fn(async (sql: string): Promise<unknown> => {
        if (sql.includes("cipher_version"))
          return v === "cipher"
            ? null
            : { cipher_version: v === "blank" ? " " : "4" };
        if (sql.includes("SELECT name"))
          return v === "metadata" || v === "snapshot"
            ? null
            : { name: "scope_metadata" };
        if (sql.includes("SELECT account_id"))
          return {
            account_id: v === "accountMismatch" ? ownerId : accountId,
            owner_id: v === "scope" ? accountId : ownerId,
          };
        return null;
      });
      const runAsync = vi.fn().mockResolvedValue({ changes: 1 }),
        getAllAsync = vi.fn(),
        closeAsync = vi.fn(),
        execAsync = vi.fn();
      const withTransactionAsync = vi.fn(async (work: () => Promise<void>) =>
        work(),
      );
      const db = {
        getFirstAsync,
        runAsync,
        getAllAsync,
        execAsync,
        closeAsync,
        withTransactionAsync,
      };
      native.open.mockImplementation(async () => {
        if (v === "late") change("background");
        if (v === "native") throw Error("native");
        return db;
      });
      native.read.mockResolvedValue(
        v === "key" ? "bad" : v === "missing" ? null : "a".repeat(64),
      );
      const options = {
        handle: v === "handle" ? "bad" : handle,
        accountId: v === "account" ? "bad" : accountId,
        ownerId: v === "owner" ? "bad" : ownerId,
        initialize: v === "snapshot",
      };
      let api!: Awaited<ReturnType<typeof openSqlCipherCandidate>>;
      const area = v === "snapshot" ? "snapshot" : "queue";
      for (const [action] of steps) {
        switch (action) {
          case "deny":
            await expect(openSqlCipherCandidate(options)).rejects.toThrow();
            expect(runAsync).not.toHaveBeenCalled();
            if (
              [
                "cipher",
                "blank",
                "metadata",
                "scope",
                "accountMismatch",
                "late",
              ].includes(v)
            )
              expect(closeAsync).toHaveBeenCalledOnce();
            break;
          case "open":
            api = await openSqlCipherCandidate(options);
            expect(api.scope).toEqual({ accountId, ownerId });
            expect(native.open).toHaveBeenCalledWith(
              "agenda-offline-" + handle + ".db",
              { useNewConnection: true },
              "/test",
            );
            if (v === "snapshot")
              expect(withTransactionAsync).toHaveBeenCalledOnce();
            break;
          case "bad": {
            getAllAsync.mockResolvedValueOnce([{ item_id: "bad" }]);
            getFirstAsync.mockResolvedValueOnce({ payload: "bad" });
            const empty = new Uint8Array();
            const attempts: Record<string, () => Promise<unknown>> = {
              id: () => api.read(area, "bad"),
              payload: () => api.write(area, id, empty),
              area: () => api.list("invalid" as "queue"),
              list: () => api.list(area),
              row: () => api.read(area, id),
              expected: () => api.removeIfUnchanged(id, empty),
              equal: () => api.removeAndInsert(id, payload, id, successor),
              empty: () => api.removeAndInsert(id, payload, next, empty),
            };
            await expect(attempts[v]()).rejects.toThrow();
            expect(runAsync).not.toHaveBeenCalled();
            break;
          }
          case "insert":
            await api.write(area, id, payload);
            expect(runAsync).toHaveBeenLastCalledWith(
              expect.stringContaining("INSERT INTO payloads"),
              area,
              id,
              payload,
            );
            break;
          case "load":
            getFirstAsync.mockResolvedValueOnce({ payload });
            getAllAsync.mockResolvedValueOnce([{ item_id: id }]);
            expect(await api.list(area)).toEqual([id]);
            expect(await api.read(area, id)).toEqual(payload);
            break;
          case "erase":
            if (area === "queue") await api.removeIfUnchanged(id, payload);
            else await api.remove(area, id);
            expect(await api.read(area, id)).toBeNull();
            break;
          case "replace":
            await api.removeAndInsert(id, payload, next, successor);
            expect(withTransactionAsync).toHaveBeenCalledOnce();
            expect(runAsync).toHaveBeenNthCalledWith(
              2,
              expect.stringContaining("AND payload = ?"),
              id,
              payload,
            );
            expect(runAsync).toHaveBeenLastCalledWith(
              expect.stringContaining("INSERT INTO payloads"),
              next,
              successor,
            );
            break;
          case "race":
            runAsync.mockResolvedValueOnce({ changes: 0 });
            await expect(
              v === "remove"
                ? api.removeIfUnchanged(id, payload)
                : api.removeAndInsert(id, payload, next, successor),
            ).rejects.toThrow("Queue item changed");
            expect(runAsync).toHaveBeenCalledTimes(2);
            break;
          case "late":
            getFirstAsync.mockImplementationOnce(async () => {
              change("background");
              return { payload };
            });
            await expect(api.read(area, id)).rejects.toThrow("locked");
            expect([...payload]).toEqual([0, 0]);
            break;
          case "close":
          case "lock":
            if (action === "lock") change("background");
            await api.close();
            await api.close();
            expect(closeAsync).toHaveBeenCalledOnce();
            await expect(api.list(area)).rejects.toThrow("locked");
            break;
          default:
            throw Error(action);
        }
      }
    });
