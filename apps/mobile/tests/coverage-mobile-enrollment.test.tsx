import { it, expect, vi } from "vitest";
import {
  canInitializeAndroidOfflineLedger,
  createSecurePurgeLedgerCandidate,
  createAndroidOfflineEnrollmentStore,
} from "../src/offline/secure-purge-ledger-candidate";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/enrollment.json";
const mock = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  module: vi.fn(),
  platform: { OS: "android" },
}));
vi.mock("expo-crypto", () => ({ getRandomBytesAsync: vi.fn() }));
vi.mock("expo", () => ({ requireOptionalNativeModule: mock.module }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: mock.get,
  setItemAsync: mock.set,
  deleteItemAsync: mock.remove,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 3,
}));
vi.mock("react-native", () => ({ Platform: mock.platform }));
const actorId = "11111111-1111-4111-8111-111111111111",
  sessionId = "22222222-2222-4222-8222-222222222222",
  handle = "a".repeat(32);
const entry = {
  actorId,
  ownerId: actorId,
  sessionId,
  handle,
  state: "initializing" as const,
  origin: "https://example.test",
};
const malformed = [
  { handle: "bad" },
  { ownerId: sessionId },
  { actorId: "bad" },
  { sessionId: "bad" },
  { origin: "http://example.test" },
  { origin: "invalid" },
  { origin: "https://example.test/path" },
  { unknown: true },
  { state: "wrong" },
  { origin: null },
];
for (const [key, steps] of Object.entries(traces)) {
  const variants: Record<string, unknown[]> = {
    Invalid: [...malformed, { state: "ready" }],
    Unknown: [...malformed.map((v) => ({ ...entry, ...v })), null, [], true],
    Rejected: ["ios", "missing", "exception", "existing"],
  };
  for (const [i, variant] of (variants[key] ?? ["normal"]).entries())
    it(key + " " + i, async () => {
      const memory = new Map<string, string>();
      let marker = "absent";
      mock.get.mockImplementation(async (k: string) => memory.get(k) ?? null);
      mock.set.mockImplementation(async (k: string, v: string) => {
        memory.set(k, v);
      });
      mock.remove.mockImplementation(async (k: string) => {
        memory.delete(k);
      });
      mock.platform.OS = variant === "ios" ? "ios" : "android";
      const native = {
        canInitializeOfflineLedger: vi.fn(async () => variant !== "existing"),
        databaseDirectory: async () => "/test",
        registerOfflineScope: async () => "android-no-backup-v1",
        removeAndConfirm: vi.fn(),
        readPurgeMarker: async () => marker,
        markPurgeMarker: async () => (marker = "pending"),
        clearPurgeMarker: async () => (marker = "absent"),
      };
      mock.module.mockImplementation(() => {
        if (variant === "exception") throw Error("unavailable");
        return variant === "missing" ? null : native;
      });
      const ledger = createSecurePurgeLedgerCandidate(),
        store = createAndroidOfflineEnrollmentStore();
      for (const [action] of steps) {
        switch (action) {
          case "recover":
            memory.set("agenda.offline.enrollment.v1", JSON.stringify(variant));
            await expect(store.read()).rejects.toThrow(
              "Invalid offline enrollment",
            );
            expect(mock.remove).not.toHaveBeenCalled();
            break;
          case "reject":
            await expect(
              ledger.initializeEmpty(canInitializeAndroidOfflineLedger),
            ).rejects.toThrow("Cannot initialize");
            expect(memory.size).toBe(0);
            break;
          case "initialize":
            await ledger.initializeEmpty(canInitializeAndroidOfflineLedger);
            expect(await ledger.listPending()).toEqual([]);
            break;
          case "register":
            await ledger.register(handle);
            expect(await ledger.isMarked(handle)).toBe(false);
            expect(await store.read()).toBeNull();
            break;
          case "bad":
            await expect(
              store.begin({ ...entry, ...(variant as object) }),
            ).rejects.toThrow();
            expect(await store.read()).toBeNull();
            break;
          case "begin":
            await store.begin(entry);
            expect(await store.read()).toEqual(entry);
            await expect(store.begin(entry)).rejects.toThrow();
            break;
          case "finish":
            await store.finish(handle);
            expect(await store.read()).toEqual({ ...entry, state: "ready" });
            await expect(store.finish(handle)).rejects.toThrow();
            break;
          case "block":
          case "mark":
            await ledger.mark(handle);
            expect(await ledger.isMarked(handle)).toBe(true);
            expect(await ledger.listPending()).toEqual([handle]);
            await expect(store.removeAfterPurge(handle)).rejects.toThrow();
            if (action === "block")
              await expect(store.finish(handle)).rejects.toThrow();
            break;
          case "cleanup":
            await ledger.clear(handle);
            expect(marker).toBe("absent");
            expect(await ledger.listPending()).toEqual([]);
            break;
          case "remove":
            await store.removeAfterPurge(handle);
            expect(await store.read()).toBeNull();
            await expect(ledger.isMarked(handle)).rejects.toThrow();
            break;
          default:
            throw Error(action);
        }
      }
    });
}
